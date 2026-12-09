package vn.hcmut.smartbus.transit;

import java.io.Serializable;
import java.util.List;

/** Read models for the public lookup API. Serializable because they are cached in Redis. */
public final class TransitDtos {

    private TransitDtos() {
    }

    public record StationMarker(long id, String name, double lat, double lng) implements Serializable {
    }

    /** Search result; routeCodes lists the routes passing the station (Figma "Tuyến 01 · 56 · 94"). */
    public record StationSummary(long id, String name, String address, double lat, double lng,
            List<String> routeCodes) {
    }

    /** Search result; directionCount is the number of directions with stops (Figma "2 chiều"). */
    public record RouteSummary(long id, String code, String name, String operatingStart, String operatingEnd,
            Integer ticketPrice, int directionCount) {
    }

    public record RouteDetail(long id, String code, String name, String routeType, String operatorName,
            Integer ticketPrice, Integer distanceM, String tripMinutes, String headway, String operatingStart,
            String operatingEnd, String color, List<DirectionDetail> directions) implements Serializable {
    }

    /** FR-04: stops in order, timetable ("biểu đồ giờ") and the road geometry as an encoded polyline. */
    public record DirectionDetail(int direction, String label, String fromName, String toName, String path,
            List<StopItem> stops, List<String> departures) implements Serializable {
    }

    public record StopItem(int seq, long stationId, String name, double lat, double lng, double distanceM)
            implements Serializable {
    }

    public record StationDetail(long id, String name, String address, double lat, double lng,
            List<StationRoute> routes) implements Serializable {
    }

    /** FR-05: each route passing the station, with its direction and final stop ("đi …"). */
    public record StationRoute(long routeId, String code, String name, int direction, String directionLabel,
            String headsign, int seq) implements Serializable {
    }
}
