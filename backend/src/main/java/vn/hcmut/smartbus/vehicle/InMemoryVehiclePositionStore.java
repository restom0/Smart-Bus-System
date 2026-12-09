package vn.hcmut.smartbus.vehicle;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import vn.hcmut.smartbus.config.AppProperties;
import vn.hcmut.smartbus.transit.Vehicle;

@Component
@ConditionalOnProperty(name = "smartbus.positions.store", havingValue = "memory")
public class InMemoryVehiclePositionStore implements VehiclePositionStore {

    private static final int PRUNE_THRESHOLD = 512;

    private final Map<String, VehiclePosition> positions = new ConcurrentHashMap<>();
    private final AppProperties properties;
    private final Clock clock;

    public InMemoryVehiclePositionStore(AppProperties properties, Clock clock) {
        this.properties = properties;
        this.clock = clock;
    }

    @Override
    public void save(VehiclePosition position) {
        Instant now = clock.instant();
        if (positions.size() >= PRUNE_THRESHOLD) {
            positions.entrySet().removeIf(entry -> isExpired(entry.getValue(), now));
        }
        positions.merge(position.key(), position,
                (existing, incoming) -> incoming.observedAt().isBefore(existing.observedAt()) ? existing : incoming);
    }

    @Override
    public Optional<VehiclePosition> find(String plate) {
        String key = Vehicle.normalizePlate(plate);
        VehiclePosition found = positions.get(key);
        if (found != null && isExpired(found, clock.instant())) {
            positions.remove(key, found);
            return Optional.empty();
        }
        return Optional.ofNullable(found);
    }

    @Override
    public List<VehiclePosition> findAll() {
        Instant now = clock.instant();
        return positions.values().stream().filter(position -> !isExpired(position, now)).toList();
    }

    @Override
    public List<VehiclePosition> findOnRoute(long routeId, int direction) {
        Instant now = clock.instant();
        return positions.values().stream()
                .filter(position -> position.routeId() == routeId && position.direction() == direction
                        && !isExpired(position, now))
                .sorted(Comparator.comparingDouble(VehiclePosition::distanceAlongM))
                .toList();
    }

    private boolean isExpired(VehiclePosition position, Instant now) {
        Duration retention = properties.positions().retention();
        return retention != null && Duration.between(position.observedAt(), now).compareTo(retention) > 0;
    }
}
