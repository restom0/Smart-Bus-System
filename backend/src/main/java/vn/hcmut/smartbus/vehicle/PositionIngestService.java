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
            Optional<Vehicle> vehicle = vehicle(waypoint.vehicle());
            if (vehicle.isEmpty() || vehicle.get().getRouteId() == null) {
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
            double speedKmh = waypoint.speed() != null ? waypoint.speed() : derivedSpeed(previous, waypoint, observedAt);
            store.save(new VehiclePosition(vehicle.get().getPlate(), routeId, match.get().direction(), waypoint.y(),
                    waypoint.x(), speedKmh, waypoint.heading(), observedAt, match.get().distanceAlongM(),
                    VehiclePosition.Source.LIVE));
            accepted++;
        }
        return new IngestResult(accepted, unknownVehicle, offRoute, outdated);
    }

    private Optional<Vehicle> vehicle(String plate) {
        String key = Vehicle.normalizePlate(plate);
        Vehicle found = roster.get(key);
        if (found == null && Instant.now().isAfter(rosterLoadedAt.plus(ROSTER_REFRESH))) {
            Map<String, Vehicle> loaded = new ConcurrentHashMap<>();
            vehicles.findAll().forEach(v -> loaded.put(Vehicle.normalizePlate(v.getPlate()), v));
            roster = loaded;
            rosterLoadedAt = Instant.now();
            found = loaded.get(key);
        }
        return Optional.ofNullable(found);
    }

    private static double derivedSpeed(VehiclePosition previous, Waypoint waypoint, Instant observedAt) {
        if (previous == null) {
            return 0;
        }
        double seconds = Duration.between(previous.observedAt(), observedAt).toMillis() / 1000.0;
        if (seconds <= 0) {
            return previous.speedKmh();
        }
        double metres = GeoMath.haversineM(previous.lat(), previous.lng(), waypoint.y(), waypoint.x());
        return metres / seconds * 3.6;
    }

    /** x = longitude, y = latitude, datetime = epoch seconds, speed in km/h (UFMS BusWayPoint naming). */
    public record Waypoint(String vehicle, long datetime, double x, double y, Double speed, Double heading) {
    }

    public record IngestResult(int accepted, int unknownVehicle, int offRoute, int outdated) {
    }
}
