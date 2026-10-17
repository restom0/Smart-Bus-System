package vn.hcmut.smartbus.vehicle;

import java.io.Serializable;
import java.time.Instant;

/**
 * Latest map-matched fix of a vehicle: where it is on its route direction ({@code distanceAlongM} on the
 * direction shape) and when the GPS observed it.
 */
public record VehiclePosition(String plate, long routeId, int direction, double lat, double lng, double speedKmh,
        Double heading, Instant observedAt, double distanceAlongM, Source source) implements Serializable {

    public enum Source { LIVE, SIMULATED, REPLAY, UNKNOWN }

    public VehiclePosition {
        source = source == null ? Source.UNKNOWN : source;
    }

    /** Old producers do not prove that their positions are live GPS. */
    public VehiclePosition(String plate, long routeId, int direction, double lat, double lng, double speedKmh,
            Double heading, Instant observedAt, double distanceAlongM) {
        this(plate, routeId, direction, lat, lng, speedKmh, heading, observedAt, distanceAlongM, Source.UNKNOWN);
    }

    public String key() {
        return vn.hcmut.smartbus.transit.Vehicle.normalizePlate(plate);
    }
}
