package vn.hcmut.smartbus.prediction;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.Test;

import vn.hcmut.smartbus.prediction.PredictionDtos.VehiclePredictions;
import vn.hcmut.smartbus.prediction.PredictionDtos.VehicleState;
import vn.hcmut.smartbus.transit.Route;
import vn.hcmut.smartbus.transit.RouteGeometryService;
import vn.hcmut.smartbus.transit.RouteRepository;
import vn.hcmut.smartbus.transit.RouteScheduleRepository;
import vn.hcmut.smartbus.transit.TransitQueryService;
import vn.hcmut.smartbus.transit.Vehicle;
import vn.hcmut.smartbus.transit.VehicleRepository;
import vn.hcmut.smartbus.vehicle.InMemoryVehiclePositionStore;

/** UC-03 2a (Figma 61-2215): a registered bus without a fix keeps its route so its stops stay visible. */
class NoPositionRouteTest {

    private final RouteRepository routes = mock(RouteRepository.class);
    private final VehicleRepository vehicles = mock(VehicleRepository.class);
    private final ArrivalPredictionService service = new ArrivalPredictionService(emptyStore(),
            mock(RouteGeometryService.class), routes, mock(RouteScheduleRepository.class),
            mock(TransitQueryService.class), mock(ActiveModelProvider.class), mock(StreamingEtaStore.class), null, Clock.systemUTC(),
            vehicles);

    private static InMemoryVehiclePositionStore emptyStore() {
        return mock(InMemoryVehiclePositionStore.class);
    }

    @Test
    void registeredBusWithoutFixKeepsItsActiveRoute() {
        Route route = mock(Route.class);
        when(route.getId()).thenReturn(75L);
        when(route.getCode()).thenReturn("152");
        when(route.isActive()).thenReturn(true);
        when(vehicles.findByNormalizedPlate("50F-002.12")).thenReturn(Optional.of(new Vehicle("50F-002.12", 75L)));
        when(routes.findById(75L)).thenReturn(Optional.of(route));

        VehiclePredictions result = service.forVehicle("50F-002.12");

        assertThat(result.state()).isEqualTo(VehicleState.NO_POSITION);
        assertThat(result.routeId()).isEqualTo(75L);
        assertThat(result.routeCode()).isEqualTo("152");
        assertThat(result.direction()).isNull();
        assertThat(result.stops()).isEqualTo(List.of());
    }

    @Test
    void unknownPlateOrInactiveRouteHasNoRoute() {
        when(vehicles.findByNormalizedPlate("SIM-99-X")).thenReturn(Optional.empty());
        assertThat(service.forVehicle("SIM-99-X").routeId()).isNull();

        Route inactive = mock(Route.class);
        when(inactive.isActive()).thenReturn(false);
        when(vehicles.findByNormalizedPlate("OLD-1")).thenReturn(Optional.of(new Vehicle("OLD-1", 9L)));
        when(routes.findById(9L)).thenReturn(Optional.of(inactive));
        assertThat(service.forVehicle("OLD-1").routeId()).isNull();
    }
}
