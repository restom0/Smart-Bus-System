package vn.hcmut.smartbus.prediction;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.OptionalLong;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import vn.hcmut.smartbus.config.AppProperties;
import vn.hcmut.smartbus.prediction.ActiveModelProvider.LoadedModel;
import vn.hcmut.smartbus.prediction.PredictionDtos.Arrival;
import vn.hcmut.smartbus.prediction.PredictionDtos.ArrivalGroup;
import vn.hcmut.smartbus.prediction.PredictionDtos.StationArrivals;
import vn.hcmut.smartbus.prediction.PredictionDtos.StopPrediction;
import vn.hcmut.smartbus.prediction.PredictionDtos.VehiclePredictions;
import vn.hcmut.smartbus.prediction.PredictionDtos.VehicleState;
import vn.hcmut.smartbus.transit.Direction;
import vn.hcmut.smartbus.transit.Route;
import vn.hcmut.smartbus.transit.RouteGeometryService;
import vn.hcmut.smartbus.transit.RouteGeometryService.DirectionGeometry;
import vn.hcmut.smartbus.transit.RouteGeometryService.StopOnShape;
import vn.hcmut.smartbus.transit.RouteRepository;
import vn.hcmut.smartbus.transit.RouteSchedule;
import vn.hcmut.smartbus.transit.RouteScheduleRepository;
import vn.hcmut.smartbus.transit.TransitDtos.StationDetail;
import vn.hcmut.smartbus.transit.TransitDtos.StationRoute;
import vn.hcmut.smartbus.transit.TransitQueryService;
import vn.hcmut.smartbus.vehicle.VehiclePosition;
import vn.hcmut.smartbus.vehicle.VehiclePositionStore;

/** UC-03 Xem thời gian xe đến: FR-06 with the display rules BR-01 to BR-07. */
@Service
public class ArrivalPredictionService {

    static final String SOURCE_LABEL = "Dự đoán";
    static final String NO_POSITION = "Chưa lấy được vị trí xe";
    static final String STALE = "Dữ liệu xe chưa cập nhật";
    static final String MODEL_UNAVAILABLE = "Dự đoán tạm thời không khả dụng";
    static final String CANNOT_PREDICT = "Chưa thể dự đoán";
    static final String ARRIVING = "Xe sắp đến";
    static final String NO_VEHICLE = "Hiện không có xe đang tới trạm";
    static final String ROUTE_INACTIVE = "Tuyến đã ngừng sử dụng";
    private static final double AT_STOP_TOLERANCE_M = 15;
    private static final int MAX_ARRIVALS = 3;
    private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");
    private static final Logger log = LoggerFactory.getLogger(ArrivalPredictionService.class);

    private final VehiclePositionStore positions;
    private final RouteGeometryService geometry;
    private final RouteRepository routes;
    private final RouteScheduleRepository schedules;
    private final TransitQueryService transit;
    private final ActiveModelProvider activeModels;
    private final StreamingEtaStore streamingEta;
    private final AppProperties properties;
    private final Clock clock;

    public ArrivalPredictionService(VehiclePositionStore positions, RouteGeometryService geometry,
            RouteRepository routes, RouteScheduleRepository schedules, TransitQueryService transit,
            ActiveModelProvider activeModels, StreamingEtaStore streamingEta, AppProperties properties, Clock clock) {
        this.positions = positions;
        this.geometry = geometry;
        this.routes = routes;
        this.schedules = schedules;
        this.transit = transit;
        this.activeModels = activeModels;
        this.streamingEta = streamingEta;
        this.properties = properties;
        this.clock = clock;
    }

    public VehiclePredictions forVehicle(String plate) {
        Optional<VehiclePosition> found = positions.find(plate);
        if (found.isEmpty()) {
            return new VehiclePredictions(plate, null, null, null, null, null, VehicleState.NO_POSITION, NO_POSITION,
                    null, SOURCE_LABEL, List.of(), null, VehiclePosition.Source.UNKNOWN);
        }
        VehiclePosition position = found.get();
        Optional<Route> route = routes.findById(position.routeId());
        String routeCode = route.map(Route::getCode).orElse(null);
        if (route.isEmpty() || !route.get().isActive()) {
            return vehicleResult(position, routeCode, VehicleState.ROUTE_INACTIVE, ROUTE_INACTIVE, null, List.of());
        }
        Instant now = clock.instant();
        if (isStale(position, now)) {
            return vehicleResult(position, routeCode, VehicleState.STALE_POSITION, STALE, null, List.of());
        }
        Optional<DirectionGeometry> shape = geometry.get(position.routeId(), position.direction());
        if (shape.isEmpty()) {
            return vehicleResult(position, routeCode, VehicleState.MODEL_UNAVAILABLE, MODEL_UNAVAILABLE, null, List.of());
        }
        List<StopOnShape> ahead = shape.get().stops().stream()
                .filter(stop -> stop.active() && stop.distanceM() > position.distanceAlongM() + AT_STOP_TOLERANCE_M)
                .limit(properties.prediction().maxStopsAhead())
                .toList();
        if (streamingEta.enabled()) {
            OptionalLong activation = streamingEta.activeId();
            Optional<StreamingEtaStore.Snapshot> snapshot = activation.isPresent()
                    ? streamingEta.find(position, activation.getAsLong()) : Optional.empty();
            if (snapshot.isEmpty()) {
                return vehicleResult(position, routeCode, VehicleState.MODEL_UNAVAILABLE, MODEL_UNAVAILABLE, null,
                        List.of());
            }
            var eta = snapshot.get();
            List<StopPrediction> stops = ahead.stream().map(stop -> stopPrediction(stop,
                    PredictionRules.fromSnapshot(eta.eta(stop.seq(), stop.stationId()), now))).toList();
            return vehicleResult(position, routeCode, VehicleState.OK, null, eta.modelCode(), stops);
        }
        try (ActiveModelProvider.Lease lease = activeModels.lease()) {
            Optional<LoadedModel> model = lease.model();
            if (model.isEmpty()) {
                return vehicleResult(position, routeCode, VehicleState.MODEL_UNAVAILABLE, MODEL_UNAVAILABLE, null,
                        List.of());
            }
            int passed = shape.get().lastPassedSeq(position.distanceAlongM());
            float[] minutes;
            try {
                minutes = predict(model.get(), position, passed, ahead);
            } catch (Exception ex) {
                log.warn("Prediction failed for {}", plate, ex);
                return vehicleResult(position, routeCode, VehicleState.MODEL_UNAVAILABLE, MODEL_UNAVAILABLE, null,
                        List.of());
            }
            List<StopPrediction> stops = stopPredictions(ahead, minutes, position.observedAt(), now,
                    properties.prediction().maxMinutes());
            return vehicleResult(position, routeCode, VehicleState.OK, null, model.get().code(), stops);
        }
    }

    /**
     * One model call covers every stop ahead (UC-03 4a, AC-10): a value the rules reject makes only that stop
     * "Chưa thể dự đoán"; the other stops keep their minutes.
     */
    static List<StopPrediction> stopPredictions(List<StopOnShape> stops, float[] minutes, Instant observedAt,
            Instant now, int maxMinutes) {
        List<StopPrediction> result = new ArrayList<>();
        for (int i = 0; i < stops.size(); i++) {
            StopOnShape stop = stops.get(i);
            PredictionRules.Estimate estimate = PredictionRules.apply(minutes[i], observedAt, now, maxMinutes);
            result.add(stopPrediction(stop, estimate));
        }
        return result;
    }

    private static StopPrediction stopPrediction(StopOnShape stop, PredictionRules.Estimate estimate) {
        return new StopPrediction(stop.seq(), stop.stationId(), stop.name(), estimate.state(),
                estimate.minutes(), formatEta(estimate.eta()), message(estimate.state()), estimate.eta());
    }

    public StationArrivals forStation(long stationId) {
        StationDetail station = transit.stationDetail(stationId);
        Instant now = clock.instant();
        if (streamingEta.enabled()) {
            return stationArrivals(station, stationId, now, Optional.empty(), streamingEta.activeId());
        }
        try (ActiveModelProvider.Lease lease = activeModels.lease()) {
            return stationArrivals(station, stationId, now, lease.model(), OptionalLong.empty());
        }
    }

    private StationArrivals stationArrivals(StationDetail station, long stationId, Instant now,
            Optional<LoadedModel> model, OptionalLong activation) {
        List<ArrivalGroup> groups = new ArrayList<>();
        for (StationRoute passing : station.routes()) {
            Optional<DirectionGeometry> shape = geometry.get(passing.routeId(), passing.direction());
            List<RankedArrival> candidates = new ArrayList<>();
            if (shape.isPresent()) {
                var targets = shape.get().stops().stream()
                        .filter(stop -> stop.active() && stop.stationId() == stationId).toList();
                if (!targets.isEmpty()) {
                    for (VehiclePosition position : positions.findOnRoute(passing.routeId(), passing.direction())) {
                        targets.stream()
                                .filter(stop -> stop.distanceM() > position.distanceAlongM() + AT_STOP_TOLERANCE_M)
                                .findFirst().ifPresent(stop -> candidates.add(
                                        stationArrival(position, stop, shape.get(), now, model, activation)));
                    }
                }
            }
            List<Arrival> arrivals = candidates.stream()
                    .sorted(RankedArrival.ORDER)
                    .limit(MAX_ARRIVALS)
                    .map(RankedArrival::arrival)
                    .toList();
            groups.add(new ArrivalGroup(passing.routeId(), passing.code(), passing.name(), passing.direction(),
                    passing.directionLabel(), passing.headsign(),
                    nextDeparture(passing.routeId(), passing.direction(), now), arrivals,
                    arrivals.isEmpty() ? NO_VEHICLE : null));
        }
        return new StationArrivals(stationId, now, activation.isPresent() || model.isPresent(), groups);
    }

    private RankedArrival stationArrival(VehiclePosition position, StopOnShape stop, DirectionGeometry shape,
            Instant now, Optional<LoadedModel> model, OptionalLong activation) {
        if (isStale(position, now)) {
            return unavailable(position, STALE);
        }
        if (activation.isPresent()) {
            return streamingEta.find(position, activation.getAsLong())
                    .map(snapshot -> rankedArrival(position, PredictionRules.fromSnapshot(
                            snapshot.eta(stop.seq(), stop.stationId()), now)))
                    .orElseGet(() -> unavailable(position, MODEL_UNAVAILABLE));
        }
        return model.map(loaded -> predictArrival(loaded, shape, stop, position, now))
                .orElseGet(() -> unavailable(position, MODEL_UNAVAILABLE));
    }

    /**
     * FR-05 order inside one route and direction: arriving vehicles, then the others by their exact predicted time
     * (before rounding to minutes, so two vehicles in the same minute keep their real order), and vehicles without a
     * prediction last. The limit of 3 applies to all of them together.
     */
    private record RankedArrival(Arrival arrival, Instant eta) {

        static final Comparator<RankedArrival> ORDER = Comparator
                .comparing((RankedArrival r) -> r.arrival().state() == PredictionRules.State.UNAVAILABLE)
                .thenComparing(r -> r.arrival().state() != PredictionRules.State.ARRIVING)
                .thenComparing(RankedArrival::eta, Comparator.nullsLast(Comparator.naturalOrder()));

    }

    private RankedArrival unavailable(VehiclePosition position, String reason) {
        return new RankedArrival(new Arrival(position.plate(), PredictionRules.State.UNAVAILABLE, null, null,
                position.observedAt(), reason, null, validUntil(position), position.source()), null);
    }

    private RankedArrival predictArrival(LoadedModel model, DirectionGeometry shape, StopOnShape target,
            VehiclePosition position, Instant now) {
        try {
            int passed = shape.lastPassedSeq(position.distanceAlongM());
            float minutes = predict(model, position, passed, List.of(target))[0];
            PredictionRules.Estimate estimate = PredictionRules.apply(minutes, position.observedAt(), now,
                    properties.prediction().maxMinutes());
            return rankedArrival(position, estimate);
        } catch (Exception ex) {
            log.warn("Prediction failed for {}", position.plate(), ex);
            return unavailable(position, CANNOT_PREDICT);
        }
    }

    private RankedArrival rankedArrival(VehiclePosition position, PredictionRules.Estimate estimate) {
        if (estimate.state() == PredictionRules.State.UNAVAILABLE) {
            return unavailable(position, CANNOT_PREDICT);
        }
        return new RankedArrival(new Arrival(position.plate(), estimate.state(), estimate.minutes(),
                formatEta(estimate.eta()), position.observedAt(), null, estimate.eta(), validUntil(position),
                position.source()), estimate.eta());
    }

    private static float[] predict(LoadedModel model, VehiclePosition position, int passedSeq, List<StopOnShape> stops)
            throws ai.onnxruntime.OrtException {
        float[][] rows = new float[stops.size()][];
        for (int i = 0; i < stops.size(); i++) {
            StopOnShape stop = stops.get(i);
            rows[i] = FeatureCatalog.row(FeatureCatalog.values(position.routeId(), position.direction(),
                    Math.max(1, stop.seq() - passedSeq), stop.distanceM() - position.distanceAlongM(),
                    position.observedAt(), position.speedKmh()), model.model().features());
        }
        return model.model().predict(rows);
    }

    private String nextDeparture(long routeId, int direction, Instant now) {
        LocalTime local = now.atZone(FeatureCatalog.LOCAL_ZONE).toLocalTime();
        return schedules.findByRouteIdOrderByDirectionAscDepartureTimeAsc(routeId).stream()
                .filter(s -> s.getDirection() == direction && !s.getDepartureTime().isBefore(local))
                .map(RouteSchedule::getDepartureTime)
                .findFirst()
                .map(HH_MM::format)
                .orElse(null);
    }

    private boolean isStale(VehiclePosition position, Instant now) {
        return Duration.between(position.observedAt(), now).compareTo(properties.positions().staleAfter()) > 0;
    }

    private VehiclePredictions vehicleResult(VehiclePosition position, String routeCode, VehicleState state,
            String message, String modelCode, List<StopPrediction> stops) {
        return new VehiclePredictions(position.plate(), position.routeId(), routeCode, position.direction(),
                Direction.label(position.direction()), position.observedAt(), state, message, modelCode, SOURCE_LABEL,
                stops, validUntil(position), position.source());
    }

    private Instant validUntil(VehiclePosition position) {
        return position.observedAt().plus(properties.positions().staleAfter());
    }

    private static String message(PredictionRules.State state) {
        return switch (state) {
            case ARRIVING -> ARRIVING;
            case UNAVAILABLE -> CANNOT_PREDICT;
            case MINUTES -> null;
        };
    }

    private static String formatEta(Instant eta) {
        return eta == null ? null : HH_MM.format(eta.atZone(FeatureCatalog.LOCAL_ZONE));
    }
}
