package vn.hcmut.smartbus.vehicle;

import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import vn.hcmut.smartbus.transit.Vehicle;

@Component
@ConditionalOnProperty(name = "smartbus.positions.store", havingValue = "memory")
public class InMemoryVehiclePositionStore implements VehiclePositionStore {

    private final Map<String, VehiclePosition> positions = new ConcurrentHashMap<>();

    @Override
    public void save(VehiclePosition position) {
        positions.put(position.key(), position);
    }

    @Override
    public Optional<VehiclePosition> find(String plate) {
        return Optional.ofNullable(positions.get(Vehicle.normalizePlate(plate)));
    }

    @Override
    public List<VehiclePosition> findOnRoute(long routeId, int direction) {
        return positions.values().stream()
                .filter(position -> position.routeId() == routeId && position.direction() == direction)
                .sorted(Comparator.comparingDouble(VehiclePosition::distanceAlongM))
                .toList();
    }
}
