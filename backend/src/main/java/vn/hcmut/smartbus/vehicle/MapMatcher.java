package vn.hcmut.smartbus.vehicle;

import java.util.Optional;

import org.springframework.stereotype.Component;

import vn.hcmut.smartbus.common.geo.Shape.Projection;
import vn.hcmut.smartbus.transit.Direction;
import vn.hcmut.smartbus.transit.RouteGeometryService;
import vn.hcmut.smartbus.transit.RouteGeometryService.DirectionGeometry;

/**
 * Places a GPS fix on one direction of the vehicle's route. A bus keeps its previous direction while it keeps
 * moving forward on it; otherwise the closer direction wins.
 */
@Component
public class MapMatcher {

    /** Fixes farther than this from both directions are treated as off-route and ignored. */
    static final double MAX_OFFSET_M = 150;
    private static final double BACKTRACK_TOLERANCE_M = 120;
    private static final double LOOKAHEAD_M = 4_000;

    private final RouteGeometryService geometry;

    public MapMatcher(RouteGeometryService geometry) {
        this.geometry = geometry;
    }

    public Optional<Match> match(long routeId, double lat, double lng, VehiclePosition previous) {
        Match best = null;
        for (int direction : new int[] {Direction.OUTBOUND, Direction.INBOUND}) {
            Optional<DirectionGeometry> shape = geometry.get(routeId, direction);
            if (shape.isEmpty()) {
                continue;
            }
            boolean continuing = previous != null && previous.routeId() == routeId && previous.direction() == direction;
            Projection projection = continuing
                    ? shape.get().shape().projectWithin(lat, lng, previous.distanceAlongM() - BACKTRACK_TOLERANCE_M,
                            previous.distanceAlongM() + LOOKAHEAD_M)
                    : shape.get().shape().project(lat, lng);
            if (projection.offsetM() > MAX_OFFSET_M) {
                continue;
            }
            Match candidate = new Match(direction, projection.distanceAlongM(), projection.offsetM());
            if (continuing && projection.distanceAlongM() >= previous.distanceAlongM() - BACKTRACK_TOLERANCE_M) {
                return Optional.of(candidate);
            }
            if (best == null || candidate.offsetM() < best.offsetM()) {
                best = candidate;
            }
        }
        return Optional.ofNullable(best);
    }

    public record Match(int direction, double distanceAlongM, double offsetM) {
    }
}
