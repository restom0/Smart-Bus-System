package vn.hcmut.smartbus.vehicle;

import java.util.List;
import java.util.Optional;

/** Live vehicle positions. Redis in deployments; in-memory for tests and single-node demos. */
public interface VehiclePositionStore {

    void save(VehiclePosition position);

    Optional<VehiclePosition> find(String plate);

    List<VehiclePosition> findAll();

    List<VehiclePosition> findOnRoute(long routeId, int direction);
}
