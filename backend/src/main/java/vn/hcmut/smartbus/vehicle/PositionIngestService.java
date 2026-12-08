package vn.hcmut.smartbus.vehicle;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.stereotype.Service;

import vn.hcmut.smartbus.common.geo.GeoMath;
import vn.hcmut.smartbus.transit.Vehicle;
import vn.hcmut.smartbus.transit.VehicleRepository;

/**
 * Accepts GPS waypoints (same fields as the HCMC UFMS BusWayPoint feed the legacy project consumed) and stores
 * the map-matched position of each known vehicle.
 */
@Service
public class PositionIngestService {

    private static final Duration ROSTER_REFRESH = Duration.ofMinutes(5);

    private final VehicleRepository vehicles;
    private final VehiclePositionStore store;
    private final MapMatcher matcher;
    private volatile Map<String, Vehicle> roster = Map.of();
    private volatile Instant rosterLoadedAt = Instant.EPOCH;

    public PositionIngestService(VehicleRepository vehicles, VehiclePositionStore store, MapMatcher matcher) {
        this.vehicles = vehicles;
        this.store = store;
        this.matcher = matcher;
    }

    public IngestResult ingest(List<Waypoint> waypoints) {
        int accepted = 0;
        int unknownVehicle = 0;
        int offRoute = 0;
        int outdated = 0;
        for (Waypoint waypoint : waypoints) {
            if (waypoint == null || waypoint.vehicle() == null || waypoint.vehicle().isBlank()) {
                unknownVehicle++;
                continue;
            }
            if (!Double.isFinite(waypoint.x()) || !Double.isFinite(waypoint.y())
                    || waypoint.y() < -90 || waypoint.y() > 90 || waypoint.x() < -180 || waypoint.x() > 180) {
                offRoute++;
                continue;
            }
            Optional<Vehicle> vehicle = vehicle(waypoint.vehicle());
            if (vehicle.isEmpty() || !vehicle.get().isActive() || vehicle.get().getRouteId() == null) {
                unknownVehicle++;
                continue;
            }
            Instant observedAt = Instant.ofEpochSecond(waypoint.datetime());
            VehiclePosition previous = store.find(waypoint.vehicle()).orElse(null);
            if (previous != null && !observedAt.isAfter(previous.observedAt())) {
                outdated++;
                continue;
            }
            long routeId = vehicle.get().getRouteId();
            Optional<MapMatcher.Match> match = matcher.match(routeId, waypoint.y(), waypoint.x(), previous);
            if (match.isEmpty()) {
                offRoute++;
                continue;
            }
            double rawSpeed = waypoint.speed() != null && Double.isFinite(waypoint.speed())
                    && waypoint.speed() >= 0 && waypoint.speed() <= 120
                    ? waypoint.speed()
                    : derivedSpeed(previous, waypoint, observedAt);
            double speedKmh = Math.clamp(rawSpeed, 0.0, 120.0);
            VehiclePosition.Source source = waypoint.source() != null ? waypoint.source() : VehiclePosition.Source.LIVE;
            store.save(new VehiclePosition(vehicle.get().getPlate(), routeId, match.get().direction(), waypoint.y(),
                    waypoint.x(), speedKmh, waypoint.heading(), observedAt, match.get().distanceAlongM(),
                    source));
            accepted++;
        }
        return new IngestResult(accepted, unknownVehicle, offRoute, outdated);
    }

    private Optional<Vehicle> vehicle(String plate) {
        String key = Vehicle.normalizePlate(plate);
        Instant now = Instant.now();
        if (now.isAfter(rosterLoadedAt.plus(ROSTER_REFRESH))) {
            Map<String, Vehicle> loaded = new ConcurrentHashMap<>();
            vehicles.findAll().forEach(v -> loaded.put(Vehicle.normalizePlate(v.getPlate()), v));
            roster = loaded;
            rosterLoadedAt = now;
        }
        return Optional.ofNullable(roster.get(key));
    }

    /**
     * P2-4: fallback when the reported speed is missing or outside 0-120 km/h: EWMA with alpha = min(1, dt / 30 s),
     * same as streaming matcher.py. Offline labels.py instead averages the last 30 s along the route.
     */
    private static double derivedSpeed(VehiclePosition previous, Waypoint waypoint, Instant observedAt) {
        if (previous == null) {
            return 0;
        }
        double seconds = Duration.between(previous.observedAt(), observedAt).toMillis() / 1000.0;
        if (seconds <= 0) {
            return previous.speedKmh();
        }
        double metres = GeoMath.haversineM(previous.lat(), previous.lng(), waypoint.y(), waypoint.x());
        double instantKmh = Math.clamp(metres / seconds * 3.6, 0.0, 120.0);
        if (previous.speedKmh() <= 0.0) {
            return instantKmh;
        }
        double alpha = Math.min(1.0, seconds / 30.0);
        return alpha * instantKmh + (1.0 - alpha) * previous.speedKmh();
    }

    /** x = longitude, y = latitude, datetime = epoch seconds, speed in km/h (UFMS BusWayPoint naming). */
    public record Waypoint(String vehicle, long datetime, double x, double y, Double speed, Double heading,
            VehiclePosition.Source source) {

        public Waypoint(String vehicle, long datetime, double x, double y, Double speed, Double heading) {
            this(vehicle, datetime, x, y, speed, heading, null);
        }
    }

    public record IngestResult(int accepted, int unknownVehicle, int offRoute, int outdated) {
    }
}
