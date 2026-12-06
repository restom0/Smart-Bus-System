package vn.hcmut.smartbus.prediction;

import java.time.Instant;
import java.util.List;
import vn.hcmut.smartbus.vehicle.VehiclePosition;

public final class PredictionDtos {

    private PredictionDtos() {
    }

    /**
     * Whether a vehicle can be predicted at all (UC-03 alternate flows): no fix yet (2a), fix older than 120 s
     * (2b, BR-04), no serving model (3a), or its route is no longer in use (FR-07: hidden from Bus users, so a saved
     * link gets no predictions either).
     */
    public enum VehicleState {
        OK,
        NO_POSITION,
        STALE_POSITION,
        MODEL_UNAVAILABLE,
        ROUTE_INACTIVE
    }

    /** FR-06 for one vehicle: every stop still ahead of it on its direction (BR-02). */
    public record VehiclePredictions(String plate, Long routeId, String routeCode, Integer direction,
            String directionLabel, Instant observedAt, VehicleState state, String message, String modelCode,
            String sourceLabel, List<StopPrediction> stops, Instant validUntil, VehiclePosition.Source source) {
    }

    public record StopPrediction(int seq, long stationId, String stationName, PredictionRules.State state,
            Integer minutes, Integer plusMinusMinutes, String eta, String scheduledEta, String externalEta,
            String message, Instant etaAt) {
    }

    /** FR-05: per route and direction at most 3 vehicles, the soonest first and those without a prediction last. */
    public record StationArrivals(long stationId, Instant generatedAt, boolean modelAvailable,
            List<ArrivalGroup> groups) {
    }

    public record ArrivalGroup(long routeId, String routeCode, String routeName, int direction, String directionLabel,
            String headsign, String nextScheduledDeparture, List<Arrival> arrivals, String emptyMessage) {
    }

    public record Arrival(String plate, PredictionRules.State state, Integer minutes, Integer plusMinusMinutes,
            String eta, Instant observedAt, String reason, Instant etaAt, Instant validUntil,
            VehiclePosition.Source source) {
    }
}
