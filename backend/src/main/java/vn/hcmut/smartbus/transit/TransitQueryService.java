package vn.hcmut.smartbus.transit;

import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.function.IntFunction;
import java.util.stream.Collectors;

import org.springframework.cache.annotation.Cacheable;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import vn.hcmut.smartbus.common.ApiException;
import vn.hcmut.smartbus.common.TextNormalizer;
import vn.hcmut.smartbus.common.geo.PolylineCodec;
import vn.hcmut.smartbus.config.PlatformConfig;
import vn.hcmut.smartbus.transit.RouteGeometryService.DirectionGeometry;
import vn.hcmut.smartbus.transit.RouteGeometryService.StopOnShape;
import vn.hcmut.smartbus.transit.TransitDtos.DirectionDetail;
import vn.hcmut.smartbus.transit.TransitDtos.RouteDetail;
import vn.hcmut.smartbus.transit.TransitDtos.RouteSummary;
import vn.hcmut.smartbus.transit.TransitDtos.StationDetail;
import vn.hcmut.smartbus.transit.TransitDtos.StationMarker;
import vn.hcmut.smartbus.transit.TransitDtos.StationRoute;
import vn.hcmut.smartbus.transit.TransitDtos.StationSummary;
import vn.hcmut.smartbus.transit.TransitDtos.StopItem;

/** Public lookups: FR-01 map, FR-02/FR-03 search, FR-04 route detail, FR-05 station detail. */
@Service
@Transactional(readOnly = true)
public class TransitQueryService {

    /** FR-02, FR-03: at most 20 results. */
    public static final int MAX_RESULTS = 20;
    private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");

    private final RouteRepository routes;
    private final StationRepository stations;
    private final RouteStopRepository routeStops;
    private final RouteScheduleRepository schedules;
    private final RouteGeometryService geometry;
    private final RouteDirectionStates directionStates;

    public TransitQueryService(RouteRepository routes, StationRepository stations, RouteStopRepository routeStops,
            RouteScheduleRepository schedules, RouteGeometryService geometry, RouteDirectionStates directionStates) {
        this.directionStates = directionStates;
        this.routes = routes;
        this.stations = stations;
        this.routeStops = routeStops;
        this.schedules = schedules;
        this.geometry = geometry;
    }

    public List<RouteSummary> searchRoutes(String query) {
        String key = TextNormalizer.searchKey(query);
        List<Route> found = routes.searchActive(key, PageRequest.of(0, MAX_RESULTS));
        Map<Long, Long> directionCounts = found.isEmpty() ? Map.of()
                : routeStops.countStopsByRoutes(found.stream().map(Route::getId).toList()).stream()
                        .filter(row -> row.getCount() > 0)
                        .collect(Collectors.groupingBy(RouteStopRepository.RouteDirectionStopCount::getRouteId,
                                Collectors.counting()));
        Map<Long, RouteScheduleRepository.ScheduleSpan> spans = found.isEmpty() ? Map.of()
                : schedules.findSpans(found.stream().map(Route::getId).toList()).stream()
                        .collect(Collectors.toMap(RouteScheduleRepository.ScheduleSpan::getRouteId,
                                Function.identity()));
        return found.stream()
                .map(route -> {
                    RouteScheduleRepository.ScheduleSpan span = spans.get(route.getId());
                    return new RouteSummary(route.getId(), route.getCode(), route.getName(),
                            format(span != null ? span.getFirst() : route.getOperatingStart()),
                            format(span != null ? span.getLast() : route.getOperatingEnd()), route.getTicketPrice(),
                            directionCounts.getOrDefault(route.getId(), 0L).intValue());
                })
                .toList();
    }

    public List<StationSummary> searchStations(String query) {
        String key = TextNormalizer.searchKey(query);
        List<Station> found = stations.searchActive(key, PageRequest.of(0, MAX_RESULTS));
        Map<Long, List<String>> codes = found.isEmpty() ? Map.of()
                : routeStops.findRouteCodes(found.stream().map(Station::getId).toList()).stream()
                        .collect(Collectors.groupingBy(RouteStopRepository.StationRouteCode::getStationId,
                                Collectors.mapping(RouteStopRepository.StationRouteCode::getCode,
                                        Collectors.toList())));
        Comparator<String> byCode = Comparator.comparingInt(String::length).thenComparing(Comparator.naturalOrder());
        return found.stream()
                .map(station -> new StationSummary(station.getId(), station.getName(), station.getAddress(),
                        station.getLat(), station.getLng(),
                        codes.getOrDefault(station.getId(), List.of()).stream().sorted(byCode).toList()))
                .toList();
    }

    @Cacheable(PlatformConfig.STATION_MARKERS_CACHE)
    public List<StationMarker> stationMarkers() {
        return stations.findByStatus(RecordStatus.ACTIVE).stream()
                .map(station -> new StationMarker(station.getId(), station.getName(), station.getLat(),
                        station.getLng()))
                .collect(Collectors.toCollection(ArrayList::new));
    }

    @Cacheable(value = PlatformConfig.ROUTE_DETAIL_CACHE, key = "#routeId")
    public RouteDetail routeDetail(long routeId) {
        Route route = activeRoute(routeId);
        // A stopped stop list hides the direction; a stopped timetable hides its departures (Figma "Ngừng sử dụng").
        Map<String, RouteDirectionStates.State> states = directionStates.forRoutes(List.of(routeId));
        IntFunction<RouteDirectionStates.State> stateOf = direction -> states.getOrDefault(
                RouteDirectionStates.key(routeId, direction), RouteDirectionStates.State.IN_USE);
        List<RouteSchedule> routeSchedules = schedules.findByRouteIdOrderByDirectionAscDepartureTimeAsc(routeId)
                .stream().filter(schedule -> stateOf.apply(schedule.getDirection()).scheduleActive()
                        && stateOf.apply(schedule.getDirection()).stopsActive())
                .toList();
        // The hours shown to passengers are the span of the departures they see in the timetable, so the two
        // always agree; the route's declared hours are only a fallback for routes without a timetable.
        LocalTime first = routeSchedules.stream().map(RouteSchedule::getDepartureTime).min(Comparator.naturalOrder())
                .orElse(route.getOperatingStart());
        LocalTime last = routeSchedules.stream().map(RouteSchedule::getDepartureTime).max(Comparator.naturalOrder())
                .orElse(route.getOperatingEnd());
        Map<Integer, List<String>> departures = routeSchedules
                .stream()
                .collect(Collectors.groupingBy(RouteSchedule::getDirection,
                        Collectors.mapping(schedule -> format(schedule.getDepartureTime()), Collectors.toList())));
        List<DirectionDetail> directions = new ArrayList<>();
        for (int direction : new int[] {Direction.OUTBOUND, Direction.INBOUND}) {
            if (!stateOf.apply(direction).stopsActive()) {
                continue;
            }
            geometry.get(routeId, direction).ifPresent(shape -> directions.add(
                    toDirection(shape, departures.getOrDefault(direction, List.of()))));
        }
        return new RouteDetail(route.getId(), route.getCode(), route.getName(), route.getRouteType(),
                route.getOperatorName(), route.getTicketPrice(), route.getDistanceM(), route.getTripMinutes(),
                route.getHeadway(), format(first), format(last),
                route.getColor(), directions);
    }

    @Cacheable(value = PlatformConfig.STATION_DETAIL_CACHE, key = "#stationId")
    public StationDetail stationDetail(long stationId) {
        Station station = stations.findById(stationId).filter(Station::isActive)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy trạm"));
        List<RouteStop> stops = routeStops.findByStationIdOrderByRouteIdAscDirectionAsc(stationId);
        Map<Long, Route> routeById = routes.findAllById(stops.stream().map(RouteStop::getRouteId).distinct().toList())
                .stream().filter(Route::isActive)
                .collect(Collectors.toMap(Route::getId, Function.identity()));
        Map<String, RouteDirectionStates.State> states = directionStates.forRoutes(routeById.keySet());
        List<StationRoute> passing = new ArrayList<>();
        for (RouteStop stop : stops) {
            Route route = routeById.get(stop.getRouteId());
            if (route == null || !states.getOrDefault(RouteDirectionStates.key(route.getId(), stop.getDirection()),
                    RouteDirectionStates.State.IN_USE).stopsActive()) {
                continue;
            }
            String headsign = geometry.get(route.getId(), stop.getDirection())
                    .map(shape -> shape.stops().getLast().name())
                    .orElse(route.getName());
            passing.add(new StationRoute(route.getId(), route.getCode(), route.getName(), stop.getDirection(),
                    Direction.label(stop.getDirection()), headsign, stop.getSeq()));
        }
        passing.sort(Comparator.comparing((StationRoute r) -> r.code().length()).thenComparing(StationRoute::code)
                .thenComparingInt(StationRoute::direction));
        return new StationDetail(station.getId(), station.getName(), station.getAddress(), station.getLat(),
                station.getLng(), passing);
    }

    public Route activeRoute(long routeId) {
        Route route = routes.findById(routeId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy tuyến"));
        if (!route.isActive()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "ROUTE_INACTIVE",
                    "Tuyến " + route.getCode() + " — " + route.getName() + " đã ngừng sử dụng", List.of());
        }
        return route;
    }

    private DirectionDetail toDirection(DirectionGeometry shape, List<String> departures) {
        List<StopItem> stops = shape.stops().stream()
                .filter(StopOnShape::active)
                .map(stop -> new StopItem(stop.seq(), stop.stationId(), stop.name(), stop.lat(), stop.lng(),
                        Math.round(stop.distanceM())))
                .toList();
        String from = stops.isEmpty() ? "" : stops.getFirst().name();
        String to = stops.isEmpty() ? "" : stops.getLast().name();
        return new DirectionDetail(shape.direction(), Direction.label(shape.direction()), from, to,
                PolylineCodec.encode(shape.shape().points()), stops, List.copyOf(departures));
    }

    private static String format(LocalTime time) {
        return time == null ? null : HH_MM.format(time);
    }
}
