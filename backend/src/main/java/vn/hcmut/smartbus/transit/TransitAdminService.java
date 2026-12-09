package vn.hcmut.smartbus.transit;

import java.text.Normalizer;
import java.time.Duration;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import org.springframework.cache.CacheManager;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import vn.hcmut.smartbus.common.ApiException;
import vn.hcmut.smartbus.common.FieldIssue;
import vn.hcmut.smartbus.common.TextNormalizer;
import vn.hcmut.smartbus.common.geo.GeoMath;
import vn.hcmut.smartbus.common.geo.LatLng;
import vn.hcmut.smartbus.common.geo.PolylineCodec;
import vn.hcmut.smartbus.config.PlatformConfig;
import vn.hcmut.smartbus.transit.AdminTransitDtos.AdminDirectionState;
import vn.hcmut.smartbus.transit.AdminTransitDtos.AdminDirectionSummary;
import vn.hcmut.smartbus.transit.AdminTransitDtos.AdminRouteDetail;
import vn.hcmut.smartbus.transit.AdminTransitDtos.AdminRouteRow;
import vn.hcmut.smartbus.transit.AdminTransitDtos.AdminStationRow;
import vn.hcmut.smartbus.transit.AdminTransitDtos.AdminStop;
import vn.hcmut.smartbus.transit.AdminTransitDtos.RouteForm;
import vn.hcmut.smartbus.transit.AdminTransitDtos.RouteRef;
import vn.hcmut.smartbus.transit.AdminTransitDtos.StationForm;
import vn.hcmut.smartbus.transit.AdminTransitDtos.StationReferences;
import vn.hcmut.smartbus.transit.AdminTransitDtos.StopRef;

/**
 * FR-07: list, add, edit and deactivate routes, stations, per-direction stop order and timetables. Nothing is
 * saved unless every check passes, and the error names the field that failed.
 */
@Service
public class TransitAdminService {

    private static final int ADMIN_LIST_LIMIT = 200;
    /** Figma stations tab has no search box, so the whole station list is returned and paged on the client. */
    private static final int STATION_LIST_LIMIT = 20_000;
    private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");
    /** Numeric route codes by value (01, 03, 18, 150), then the others alphabetically (D4, T01). */
    private static final Comparator<String> ROUTE_CODE_ORDER = Comparator
            .comparing((String code) -> !isNumber(code))
            .thenComparing(code -> isNumber(code) ? Long.parseLong(code) : 0L)
            .thenComparing(Comparator.naturalOrder());

    private final RouteRepository routes;
    private final StationRepository stations;
    private final RouteStopRepository routeStops;
    private final RouteScheduleRepository schedules;
    private final RouteGeometryService geometry;
    private final CacheManager cacheManager;
    private final RouteDirectionStates directionStates;

    public TransitAdminService(RouteRepository routes, StationRepository stations, RouteStopRepository routeStops,
            RouteScheduleRepository schedules, RouteGeometryService geometry, CacheManager cacheManager,
            RouteDirectionStates directionStates) {
        this.directionStates = directionStates;
        this.routes = routes;
        this.stations = stations;
        this.routeStops = routeStops;
        this.schedules = schedules;
        this.geometry = geometry;
        this.cacheManager = cacheManager;
    }

    // Routes ---------------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public List<AdminRouteRow> listRoutes(String query) {
        List<Route> found = routes.searchAll(TextNormalizer.searchKey(query), PageRequest.of(0, ADMIN_LIST_LIMIT));
        if (found.isEmpty()) {
            return List.of();
        }
        Map<String, Long> stopCounts = routeStops.countStopsByRoutes(found.stream().map(Route::getId).toList()).stream()
                .collect(Collectors.toMap(c -> c.getRouteId() + ":" + c.getDirection(),
                        RouteStopRepository.RouteDirectionStopCount::getCount));
        List<Long> ids = found.stream().map(Route::getId).toList();
        Map<String, List<RouteStop>> stopsByDirection = routeStops.findByRouteIdInOrderByRouteIdAscDirectionAscSeqAsc(ids)
                .stream().collect(Collectors.groupingBy(stop -> stop.getRouteId() + ":" + stop.getDirection()));
        Map<String, List<LocalTime>> departuresByDirection = schedules
                .findByRouteIdInOrderByRouteIdAscDirectionAscDepartureTimeAsc(ids).stream()
                .collect(Collectors.groupingBy(s -> s.getRouteId() + ":" + s.getDirection(),
                        Collectors.mapping(RouteSchedule::getDepartureTime, Collectors.toList())));
        List<Long> endStationIds = stopsByDirection.values().stream()
                .flatMap(list -> Stream.of(list.getFirst().getStationId(), list.getLast().getStationId()))
                .distinct().toList();
        Map<Long, String> stationNames = stations.findAllById(endStationIds).stream()
                .collect(Collectors.toMap(Station::getId, Station::getName));
        Map<String, RouteDirectionStates.State> states = directionStates.forRoutes(ids);
        return found.stream()
                .map(route -> new AdminRouteRow(route.getId(), route.getCode(), route.getName(), route.getStatus(),
                        stopCounts.getOrDefault(route.getId() + ":" + Direction.OUTBOUND, 0L),
                        stopCounts.getOrDefault(route.getId() + ":" + Direction.INBOUND, 0L), route.getUpdatedAt(),
                        directionSummaries(route.getId(), stopsByDirection, departuresByDirection, stationNames,
                                states)))
                .toList();
    }

    private static List<AdminDirectionSummary> directionSummaries(long routeId,
            Map<String, List<RouteStop>> stopsByDirection, Map<String, List<LocalTime>> departuresByDirection,
            Map<Long, String> stationNames, Map<String, RouteDirectionStates.State> states) {
        List<AdminDirectionSummary> result = new ArrayList<>();
        for (int direction : new int[] {Direction.OUTBOUND, Direction.INBOUND}) {
            String key = routeId + ":" + direction;
            List<RouteStop> stops = stopsByDirection.getOrDefault(key, List.of());
            List<LocalTime> times = departuresByDirection.getOrDefault(key, List.of());
            if (stops.isEmpty() && times.isEmpty()) {
                continue;
            }
            Integer headway = null;
            if (times.size() > 1) {
                List<Long> gaps = new ArrayList<>();
                for (int i = 1; i < times.size(); i++) {
                    gaps.add(Duration.between(times.get(i - 1), times.get(i)).toMinutes());
                }
                gaps.sort(Comparator.naturalOrder());
                headway = Math.toIntExact(gaps.get(gaps.size() / 2));
            }
            RouteDirectionStates.State state = states.getOrDefault(key, RouteDirectionStates.State.IN_USE);
            result.add(new AdminDirectionSummary(direction, Direction.label(direction),
                    stops.isEmpty() ? null : stationNames.get(stops.getFirst().getStationId()),
                    stops.isEmpty() ? null : stationNames.get(stops.getLast().getStationId()),
                    stops.size(), times.size(),
                    times.isEmpty() ? null : times.getFirst().format(HH_MM),
                    times.isEmpty() ? null : times.getLast().format(HH_MM), headway, state.stopsActive(),
                    state.scheduleActive()));
        }
        return result;
    }

    @Transactional(readOnly = true)
    public AdminRouteDetail routeForEdit(long routeId) {
        Route route = routes.findById(routeId).orElseThrow(() -> ApiException.notFound("Không tìm thấy tuyến"));
        List<RouteStop> stops = routeStops.findByRouteIdOrderByDirectionAscSeqAsc(routeId);
        Map<Long, Station> byId = stations.findAllById(stops.stream().map(RouteStop::getStationId).toList()).stream()
                .collect(Collectors.toMap(Station::getId, Function.identity()));
        Map<Integer, List<String>> departures = schedules.findByRouteIdOrderByDirectionAscDepartureTimeAsc(routeId)
                .stream().collect(Collectors.groupingBy(RouteSchedule::getDirection,
                        Collectors.mapping(s -> HH_MM.format(s.getDepartureTime()), Collectors.toList())));
        return new AdminRouteDetail(route.getId(), route.getCode(), route.getName(), route.getRouteType(),
                route.getOperatorName(), route.getTicketPrice(), format(route.getOperatingStart()),
                format(route.getOperatingEnd()), route.getStatus(), adminStops(stops, byId, Direction.OUTBOUND),
                adminStops(stops, byId, Direction.INBOUND), departures.getOrDefault(Direction.OUTBOUND, List.of()),
                departures.getOrDefault(Direction.INBOUND, List.of()), adminDirectionStates(routeId));
    }

    private List<AdminDirectionState> adminDirectionStates(long routeId) {
        Map<String, RouteDirectionStates.State> states = directionStates.forRoutes(List.of(routeId));
        return IntStream.of(Direction.OUTBOUND, Direction.INBOUND)
                .mapToObj(direction -> {
                    RouteDirectionStates.State state = states.getOrDefault(RouteDirectionStates.key(routeId, direction),
                            RouteDirectionStates.State.IN_USE);
                    return new AdminDirectionState(direction, state.stopsActive(), state.scheduleActive());
                })
                .toList();
    }

    /**
     * Stops or resumes one direction's stop list or timetable (Figma "Ngừng sử dụng lộ trình / lịch chạy"). The
     * records stay; passengers no longer see them.
     */
    @Transactional
    public void setDirectionPartActive(long routeId, int direction, RouteDirectionStates.Part part, boolean active) {
        if (direction != Direction.OUTBOUND && direction != Direction.INBOUND) {
            throw ApiException.badRequest("Chiều phải là 0 (Lượt đi) hoặc 1 (Lượt về)");
        }
        routes.findById(routeId).orElseThrow(() -> ApiException.notFound("Không tìm thấy tuyến"));
        directionStates.set(routeId, direction, part, active);
        evictCaches(List.of(routeId));
    }

    @Transactional
    public long createRoute(RouteForm form) {
        ValidatedRoute valid = validate(form, null);
        Route route = new Route(valid.code(), valid.name());
        route.describe(form.routeType(), form.operatorName(), form.ticketPrice(), valid.start(), valid.end());
        routes.save(route);
        saveStopsAndTimetable(route.getId(), valid);
        evictCaches(List.of(route.getId()));
        return route.getId();
    }

    @Transactional
    public void updateRoute(long routeId, RouteForm form) {
        Route route = routes.findById(routeId).orElseThrow(() -> ApiException.notFound("Không tìm thấy tuyến"));
        ValidatedRoute valid = validate(form, routeId);
        route.rename(valid.code(), valid.name());
        route.describe(form.routeType(), form.operatorName(), form.ticketPrice(), valid.start(), valid.end());
        saveStopsAndTimetable(routeId, valid);
        evictCaches(List.of(routeId));
    }

    @Transactional
    public void setRouteActive(long routeId, boolean active) {
        Route route = routes.findById(routeId).orElseThrow(() -> ApiException.notFound("Không tìm thấy tuyến"));
        if (active) {
            route.activate();
        } else {
            route.deactivate();
        }
        evictCaches(List.of(routeId));
    }

    @Transactional
    public void updateRouteStops(long routeId, int direction, List<StopRef> stops) {
        if (direction != Direction.OUTBOUND && direction != Direction.INBOUND) {
            throw ApiException.badRequest("Chiều lộ trình phải là 0 (Lượt đi) hoặc 1 (Lượt về)");
        }
        routes.findById(routeId).orElseThrow(() -> ApiException.notFound("Không tìm thấy tuyến"));
        if (!directionStates.of(routeId, direction).stopsActive()) {
            throw ApiException.conflict("Lộ trình " + Direction.label(direction) + " đã ngừng sử dụng, không sửa được");
        }
        List<FieldIssue> issues = new ArrayList<>();
        List<Long> ids = validateStops(stops, "stops", issues);
        if (ids.size() < 2) {
            issues.add(new FieldIssue("stops", "Lộ trình cần ít nhất 2 trạm"));
        }
        if (!issues.isEmpty()) {
            throw ApiException.invalid("Lộ trình chưa hợp lệ, chưa được lưu", issues);
        }
        replaceDirection(routeId, direction, ids);
        evictCaches(List.of(routeId));
    }

    @Transactional
    public void updateRouteSchedules(long routeId, int direction, List<String> departures) {
        if (direction != Direction.OUTBOUND && direction != Direction.INBOUND) {
            throw ApiException.badRequest("Chiều lịch chạy phải là 0 (Lượt đi) hoặc 1 (Lượt về)");
        }
        routes.findById(routeId).orElseThrow(() -> ApiException.notFound("Không tìm thấy tuyến"));
        if (!directionStates.of(routeId, direction).scheduleActive()) {
            throw ApiException.conflict("Lịch chạy " + Direction.label(direction) + " đã ngừng sử dụng, không sửa được");
        }
        List<FieldIssue> issues = new ArrayList<>();
        List<LocalTime> times = parseDepartures(departures, "departures", issues);
        if (!issues.isEmpty()) {
            throw ApiException.invalid("Lịch chạy chưa hợp lệ, chưa được lưu", issues);
        }
        schedules.deleteByRouteIdAndDirection(routeId, direction);
        times.forEach(t -> schedules.save(new RouteSchedule(routeId, direction, t)));
        evictCaches(List.of(routeId));
    }

    public List<String> generateSchedules(String firstTime, String lastTime, Integer headwayMinutes) {
        List<FieldIssue> issues = new ArrayList<>();
        LocalTime start = parseTime(firstTime, "firstTime", issues);
        LocalTime end = parseTime(lastTime, "lastTime", issues);
        if (start == null) {
            issues.add(new FieldIssue("firstTime", "Nhập giờ xuất bến đầu tiên (HH:mm)"));
        }
        if (end == null) {
            issues.add(new FieldIssue("lastTime", "Nhập giờ xuất bến cuối cùng (HH:mm)"));
        }
        if (headwayMinutes == null || headwayMinutes < 1 || headwayMinutes > 240) {
            issues.add(new FieldIssue("headwayMinutes", "Giãn cách phải từ 1 đến 240 phút"));
        }
        if (start != null && end != null && end.isBefore(start)) {
            issues.add(new FieldIssue("lastTime", "Giờ cuối phải sau hoặc bằng giờ đầu"));
        }
        if (!issues.isEmpty()) {
            throw ApiException.invalid("Thông số tạo lịch chạy chưa hợp lệ", issues);
        }
        List<String> out = new ArrayList<>();
        int startMin = start.getHour() * 60 + start.getMinute();
        int endMin = end.getHour() * 60 + end.getMinute();
        for (int m = startMin; m <= endMin; m += headwayMinutes) {
            out.add(String.format("%02d:%02d", m / 60, m % 60));
        }
        return out;
    }

    @Transactional(readOnly = true)
    public AdminStationRow stationForEdit(long stationId) {
        Station station = stations.findById(stationId).orElseThrow(() -> ApiException.notFound("Không tìm thấy trạm"));
        Map<Long, List<String>> routeCodes = routeCodesByStation(List.of(stationId));
        return new AdminStationRow(station.getId(), station.getCode(), station.getName(),
                station.getAddress(), station.getLat(), station.getLng(), station.getStatus(),
                station.getUpdatedAt(), routeCodes.getOrDefault(station.getId(), List.of()));
    }

    // Stations -------------------------------------------------------------------------------

    @Transactional(readOnly = true)
    public List<AdminStationRow> listStations(String query) {
        List<Station> found = stations.searchAll(TextNormalizer.searchKey(query), trim(query).toLowerCase(Locale.ROOT),
                PageRequest.of(0, STATION_LIST_LIMIT));
        Map<Long, List<String>> routeCodes = routeCodesByStation(found.stream().map(Station::getId).toList());
        return found.stream()
                .map(station -> new AdminStationRow(station.getId(), station.getCode(), station.getName(),
                        station.getAddress(), station.getLat(), station.getLng(), station.getStatus(),
                        station.getUpdatedAt(), routeCodes.getOrDefault(station.getId(), List.of())))
                .toList();
    }

    /** One query for the whole page of stations instead of one per row. */
    private Map<Long, List<String>> routeCodesByStation(List<Long> stationIds) {
        if (stationIds.isEmpty()) {
            return Map.of();
        }
        return routeStops.findRouteCodes(stationIds).stream()
                .collect(Collectors.groupingBy(RouteStopRepository.StationRouteCode::getStationId,
                        Collectors.mapping(RouteStopRepository.StationRouteCode::getCode,
                                Collectors.collectingAndThen(Collectors.toCollection(() -> new TreeSet<>(ROUTE_CODE_ORDER)),
                                        List::copyOf))));
    }

    @Transactional
    public long createStation(StationForm form) {
        String code = validate(form, null);
        Station station = stations.save(new Station(code, form.name(), form.address(), form.lat(), form.lng()));
        evictCaches(List.of());
        return station.getId();
    }

    /**
     * UC-04 postcondition: every route through the station shows the new name and position on the next read. A moved
     * station takes the road segments next to it along as straight lines; the rest of each geometry is kept.
     */
    @Transactional
    public void updateStation(long stationId, StationForm form) {
        Station station = stations.findById(stationId).orElseThrow(() -> ApiException.notFound("Không tìm thấy trạm"));
        String code = validate(form, stationId);
        boolean moved = station.getLat() != form.lat() || station.getLng() != form.lng();
        station.update(code, form.name(), form.address(), form.lat(), form.lng());
        List<RouteStop> uses = routeStops.findByStationIdOrderByRouteIdAscDirectionAsc(stationId);
        if (moved) {
            reshapeAround(stationId, uses);
        }
        evictCaches(routeIds(uses));
    }

    @Transactional(readOnly = true)
    public StationReferences stationReferences(long stationId) {
        Station station = stations.findById(stationId).orElseThrow(() -> ApiException.notFound("Không tìm thấy trạm"));
        List<RouteStop> stops = routeStops.findByStationIdOrderByRouteIdAscDirectionAsc(stationId);
        Map<Long, Route> byId = routes.findAllById(stops.stream().map(RouteStop::getRouteId).distinct().toList())
                .stream().collect(Collectors.toMap(Route::getId, Function.identity()));
        List<RouteRef> refs = stops.stream()
                .filter(stop -> byId.containsKey(stop.getRouteId()))
                .map(stop -> {
                    Route route = byId.get(stop.getRouteId());
                    return new RouteRef(route.getId(), route.getCode(), route.getName(), stop.getDirection(),
                            Direction.label(stop.getDirection()), stop.getSeq());
                })
                .distinct()
                .toList();
        return new StationReferences(station.getId(), station.getName(), refs);
    }

    /** AC-12: the station disappears for bus users but the record stays. */
    @Transactional
    public void setStationActive(long stationId, boolean active) {
        Station station = stations.findById(stationId).orElseThrow(() -> ApiException.notFound("Không tìm thấy trạm"));
        if (active) {
            station.activate();
        } else {
            station.deactivate();
        }
        evictCaches(routeIds(routeStops.findByStationIdOrderByRouteIdAscDirectionAsc(stationId)));
    }

    // Validation -----------------------------------------------------------------------------

    private record ValidatedRoute(String code, String name, LocalTime start, LocalTime end, List<Long> outbound,
            List<Long> inbound, List<LocalTime> outboundDepartures, List<LocalTime> inboundDepartures) {
    }

    private ValidatedRoute validate(RouteForm form, Long routeId) {
        List<FieldIssue> issues = new ArrayList<>();
        String code = trim(form.code());
        String name = trim(form.name());
        if (code.isEmpty()) {
            issues.add(new FieldIssue("code", "Nhập mã tuyến"));
        } else if (code.length() > 32) {
            issues.add(new FieldIssue("code", "Mã tuyến tối đa 32 ký tự"));
        } else if (routeId == null ? routes.existsByCodeIgnoreCase(code)
                : routes.existsByCodeIgnoreCaseAndIdNot(code, routeId)) {
            issues.add(new FieldIssue("code", "Mã tuyến \"" + code + "\" đã tồn tại"));
        }
        if (name.isEmpty()) {
            issues.add(new FieldIssue("name", "Nhập tên tuyến"));
        }
        issues.addAll(Route.sizeIssues(code, name, form.routeType(), form.operatorName()));
        if (form.ticketPrice() != null && form.ticketPrice() < 0) {
            issues.add(new FieldIssue("ticketPrice", "Giá vé không được âm"));
        }
        LocalTime start = parseTime(form.operatingStart(), "operatingStart", issues);
        LocalTime end = parseTime(form.operatingEnd(), "operatingEnd", issues);
        List<Long> outbound = validateStops(form.outbound(), "outbound", issues);
        List<Long> inbound = validateStops(form.inbound(), "inbound", issues);
        // Figma UC-04 "Thêm tuyến": a route may be saved before its stops; a direction that has stops needs 2.
        if (outbound.size() == 1) {
            issues.add(new FieldIssue("outbound", "Lộ trình cần ít nhất 2 trạm ở một chiều"));
        }
        if (inbound.size() == 1) {
            issues.add(new FieldIssue("inbound", "Lộ trình cần ít nhất 2 trạm ở một chiều"));
        }
        List<LocalTime> outboundDepartures = parseDepartures(form.outboundDepartures(), "outboundDepartures", issues);
        List<LocalTime> inboundDepartures = parseDepartures(form.inboundDepartures(), "inboundDepartures", issues);
        if (!issues.isEmpty()) {
            throw ApiException.invalid("Dữ liệu chưa hợp lệ, tuyến chưa được lưu", issues);
        }
        return new ValidatedRoute(code, name, start, end, outbound, inbound, outboundDepartures, inboundDepartures);
    }

    /** Stations must exist and be active; seq must run 1, 2, 3, … without gaps or repeats. */
    private List<Long> validateStops(List<StopRef> stops, String field, List<FieldIssue> issues) {
        if (stops == null || stops.isEmpty()) {
            return List.of();
        }
        List<StopRef> ordered = stops.stream()
                .sorted(Comparator.comparing(stop -> stop.seq() == null ? Integer.MAX_VALUE : stop.seq()))
                .toList();
        Map<Long, Station> byId = stations.findAllById(ordered.stream().map(StopRef::stationId)
                .filter(Objects::nonNull).toList()).stream()
                .collect(Collectors.toMap(Station::getId, Function.identity()));
        List<Long> ids = new ArrayList<>();
        for (int i = 0; i < ordered.size(); i++) {
            StopRef stop = ordered.get(i);
            String path = field + "[" + i + "]";
            if (stop.seq() == null || stop.seq() != i + 1) {
                issues.add(new FieldIssue(path + ".seq", "Thứ tự trạm phải liên tục từ 1 (vị trí " + (i + 1) + ")"));
            }
            Station station = stop.stationId() == null ? null : byId.get(stop.stationId());
            if (station == null) {
                issues.add(new FieldIssue(path + ".stationId", "Trạm không tồn tại"));
            } else if (!station.isActive()) {
                issues.add(new FieldIssue(path + ".stationId", "Trạm \"" + station.getName() + "\" đã ngừng sử dụng"));
            } else {
                ids.add(station.getId());
            }
        }
        return ids;
    }

    /** Returns the code as it will be stored. */
    private String validate(StationForm form, Long stationId) {
        List<FieldIssue> issues = new ArrayList<>();
        String code = Normalizer.normalize(trim(form.code()), Normalizer.Form.NFC);
        if (code.isEmpty()) {
            issues.add(new FieldIssue("code", "Nhập mã trạm"));
        } else if (code.length() > 32) {
            issues.add(new FieldIssue("code", "Mã trạm tối đa 32 ký tự"));
        } else if (stationId == null ? stations.existsByCodeIgnoreCase(code)
                : stations.existsByCodeIgnoreCaseAndIdNot(code, stationId)) {
            issues.add(new FieldIssue("code", "Mã trạm \"" + code + "\" đã tồn tại"));
        }
        if (trim(form.name()).isEmpty()) {
            issues.add(new FieldIssue("name", "Nhập tên trạm"));
        }
        Station.sizeIssue(form.name(), form.address()).ifPresent(issues::add);
        if (form.lat() == null || form.lat() < -90 || form.lat() > 90) {
            issues.add(new FieldIssue("lat", "Vĩ độ phải trong khoảng -90 đến 90"));
        }
        if (form.lng() == null || form.lng() < -180 || form.lng() > 180) {
            issues.add(new FieldIssue("lng", "Kinh độ phải trong khoảng -180 đến 180"));
        }
        if (!issues.isEmpty()) {
            throw ApiException.invalid("Dữ liệu chưa hợp lệ, trạm chưa được lưu", issues);
        }
        return code;
    }

    private static LocalTime parseTime(String value, String field, List<FieldIssue> issues) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return LocalTime.parse(value.trim(), HH_MM);
        } catch (DateTimeParseException ex) {
            issues.add(new FieldIssue(field, "Giờ phải có dạng HH:mm"));
            return null;
        }
    }

    private static List<LocalTime> parseDepartures(List<String> values, String field, List<FieldIssue> issues) {
        TreeSet<LocalTime> times = new TreeSet<>();
        if (values == null) {
            return List.of();
        }
        for (int i = 0; i < values.size(); i++) {
            LocalTime time = parseTime(values.get(i), field + "[" + i + "]", issues);
            if (time != null) {
                times.add(time);
            }
        }
        return List.copyOf(times);
    }

    // Persistence ----------------------------------------------------------------------------

    private void saveStopsAndTimetable(long routeId, ValidatedRoute valid) {
        replaceDirection(routeId, Direction.OUTBOUND, valid.outbound());
        replaceDirection(routeId, Direction.INBOUND, valid.inbound());
        schedules.deleteByRouteId(routeId);
        valid.outboundDepartures().forEach(t -> schedules.save(new RouteSchedule(routeId, Direction.OUTBOUND, t)));
        valid.inboundDepartures().forEach(t -> schedules.save(new RouteSchedule(routeId, Direction.INBOUND, t)));
    }

    /** Keeps the stored road geometry when the stop order is unchanged; new orders get straight segments. */
    private void replaceDirection(long routeId, int direction, List<Long> stationIds) {
        List<RouteStop> existing = routeStops.findByRouteIdAndDirectionOrderBySeqAsc(routeId, direction);
        if (existing.stream().map(RouteStop::getStationId).toList().equals(stationIds)) {
            return;
        }
        routeStops.deleteDirection(routeId, direction);
        Map<Long, Station> byId = stations.findAllById(stationIds).stream()
                .collect(Collectors.toMap(Station::getId, Function.identity()));
        double cumulative = 0;
        Station previous = null;
        for (int i = 0; i < stationIds.size(); i++) {
            Station station = byId.get(stationIds.get(i));
            String path = "";
            if (previous != null) {
                cumulative += GeoMath.haversineM(previous.getLat(), previous.getLng(), station.getLat(), station.getLng());
                path = PolylineCodec.encode(List.of(new LatLng(previous.getLat(), previous.getLng()),
                        new LatLng(station.getLat(), station.getLng())));
            }
            routeStops.save(new RouteStop(routeId, direction, i + 1, station.getId(), cumulative, path));
            previous = station;
        }
    }

    /**
     * Segments from and to the moved station become straight lines; the distance along the direction of every
     * later stop shifts by the change in length, so the stored distances of untouched segments stay as they were.
     */
    private void reshapeAround(long stationId, List<RouteStop> uses) {
        Set<String> directions = new HashSet<>();
        for (RouteStop use : uses) {
            if (!directions.add(use.getRouteId() + ":" + use.getDirection())) {
                continue;
            }
            List<RouteStop> stops = routeStops.findByRouteIdAndDirectionOrderBySeqAsc(use.getRouteId(),
                    use.getDirection());
            Map<Long, Station> byId = stations.findAllById(stops.stream().map(RouteStop::getStationId).toList())
                    .stream().collect(Collectors.toMap(Station::getId, Function.identity()));
            double[] oldDistance = stops.stream().mapToDouble(RouteStop::getDistanceM).toArray();
            double shift = 0;
            for (int i = 1; i < stops.size(); i++) {
                RouteStop previous = stops.get(i - 1);
                RouteStop stop = stops.get(i);
                if (previous.getStationId() == stationId || stop.getStationId() == stationId) {
                    Station from = byId.get(previous.getStationId());
                    Station to = byId.get(stop.getStationId());
                    double length = GeoMath.haversineM(from.getLat(), from.getLng(), to.getLat(), to.getLng());
                    shift += length - (oldDistance[i] - oldDistance[i - 1]);
                    stop.reshape(oldDistance[i] + shift, PolylineCodec.encode(List.of(
                            new LatLng(from.getLat(), from.getLng()), new LatLng(to.getLat(), to.getLng()))));
                } else if (shift != 0) {
                    stop.reshape(oldDistance[i] + shift, stop.getPathFromPrev());
                }
            }
        }
    }

    private List<AdminStop> adminStops(List<RouteStop> stops, Map<Long, Station> byId, int direction) {
        return stops.stream()
                .filter(stop -> stop.getDirection() == direction)
                .map(stop -> {
                    Station station = byId.get(stop.getStationId());
                    return new AdminStop(stop.getSeq(), stop.getStationId(), station == null ? "?" : station.getName(),
                            station != null && station.isActive());
                })
                .toList();
    }

    private static List<Long> routeIds(List<RouteStop> stops) {
        return stops.stream().map(RouteStop::getRouteId).distinct().toList();
    }

    /**
     * Runs after the commit: a read between the change and the commit would otherwise load the old rows and keep
     * them in the cache.
     */
    private void evictCaches(Collection<Long> routeIds) {
        Runnable evict = () -> {
            routeIds.forEach(geometry::invalidate);
            for (String name : List.of(PlatformConfig.ROUTE_DETAIL_CACHE, PlatformConfig.STATION_DETAIL_CACHE,
                    PlatformConfig.STATION_MARKERS_CACHE)) {
                var cache = cacheManager.getCache(name);
                if (cache != null) {
                    cache.clear();
                }
            }
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    evict.run();
                }
            });
        } else {
            evict.run();
        }
    }

    private static String trim(String value) {
        return value == null ? "" : value.trim();
    }

    private static String format(LocalTime time) {
        return time == null ? null : HH_MM.format(time);
    }

    private static boolean isNumber(String code) {
        return code.matches("\\d{1,18}");
    }
}
