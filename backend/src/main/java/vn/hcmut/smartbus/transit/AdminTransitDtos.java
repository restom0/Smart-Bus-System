package vn.hcmut.smartbus.transit;

import java.time.Instant;
import java.util.List;

/** Admin editing of routes, stops, timetables and stations (UC-04, FR-07). */
public final class AdminTransitDtos {

    private AdminTransitDtos() {
    }

    public record StopRef(Integer seq, Long stationId) {
    }

    /** Times are "HH:mm"; stop lists hold the ordered stations of each direction (seq from 1). */
    public record RouteForm(String code, String name, String routeType, String operatorName, Integer ticketPrice,
            String operatingStart, String operatingEnd, List<StopRef> outbound, List<StopRef> inbound,
            List<String> outboundDepartures, List<String> inboundDepartures) {
    }

    public record StationForm(String code, String name, String address, Double lat, Double lng) {
    }

    public record AdminRouteRow(long id, String code, String name, RecordStatus status, long outboundStops,
            long inboundStops, Instant updatedAt, List<AdminDirectionSummary> directions) {
    }

    /**
     * One row of the Figma "Lộ trình theo chiều" and "Lịch chạy" tabs: first and last stop, stop count, and the
     * departures of that direction (count, first, last, median gap in minutes; null when there are none), and whether
     * the stop list and the timetable are still in use (Figma "Ngừng sử dụng lộ trình / lịch chạy").
     */
    public record AdminDirectionSummary(int direction, String label, String firstStop, String lastStop, int stopCount,
            int departureCount, String firstDeparture, String lastDeparture, Integer headwayMinutes,
            boolean stopsActive, boolean scheduleActive) {
    }

    public record AdminStop(int seq, long stationId, String name, boolean active) {
    }

    public record AdminRouteDetail(long id, String code, String name, String routeType, String operatorName,
            Integer ticketPrice, String operatingStart, String operatingEnd, RecordStatus status,
            List<AdminStop> outbound, List<AdminStop> inbound, List<String> outboundDepartures,
            List<String> inboundDepartures, List<AdminDirectionState> directionStates) {
    }

    /** Whether one direction's stop list and timetable are in use. */
    public record AdminDirectionState(int direction, boolean stopsActive, boolean scheduleActive) {
    }

    /** {@code routeCodes}: every route listing the station, active or not, numeric codes first. */
    public record AdminStationRow(long id, String code, String name, String address, double lat, double lng,
            RecordStatus status, Instant updatedAt, List<String> routeCodes) {
    }

    public record RouteRef(long routeId, String code, String name, int direction, String directionLabel, int seq) {
    }

    /** UC-04 3a: routes still listing the station, shown before the Admin confirms "Ngừng sử dụng". */
    public record StationReferences(long stationId, String name, List<RouteRef> routes) {
    }

    public record DirectionStopsForm(List<StopRef> stops) {
    }

    public record DirectionSchedulesForm(List<String> departures) {
    }

    public record ScheduleGenerateRequest(String firstTime, String lastTime, Integer headwayMinutes) {
    }

    public record ScheduleGenerateResponse(List<String> departures) {
    }

    public record SavedId(long id) {
    }
}
