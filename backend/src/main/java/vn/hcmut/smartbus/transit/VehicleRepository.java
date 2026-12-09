package vn.hcmut.smartbus.transit;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

public interface VehicleRepository extends JpaRepository<Vehicle, Long> {

    List<Vehicle> findByRouteIdOrderByPlateAsc(Long routeId);

    Optional<Vehicle> findFirstByPlateIgnoreCase(String plate);

    /** Registered vehicle for a plate written with any punctuation ("51B-302.31", "51B30231"). */
    default Optional<Vehicle> findByNormalizedPlate(String plate) {
        String key = Vehicle.normalizePlate(plate);
        if (key.isEmpty()) {
            return Optional.empty();
        }
        return findFirstByPlateIgnoreCase(plate)
                .or(() -> findAll().stream().filter(v -> Vehicle.normalizePlate(v.getPlate()).equals(key)).findFirst());
    }
}
