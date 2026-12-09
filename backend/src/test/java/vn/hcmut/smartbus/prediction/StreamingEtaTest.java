package vn.hcmut.smartbus.prediction;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.OptionalLong;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.ObjectMapper;
import vn.hcmut.smartbus.config.AppProperties;
import vn.hcmut.smartbus.prediction.PredictionDtos.VehicleState;
import vn.hcmut.smartbus.transit.Route;
import vn.hcmut.smartbus.transit.RouteGeometryService;
import vn.hcmut.smartbus.transit.RouteGeometryService.DirectionGeometry;
import vn.hcmut.smartbus.transit.RouteGeometryService.StopOnShape;
import vn.hcmut.smartbus.transit.RouteRepository;
import vn.hcmut.smartbus.transit.RouteScheduleRepository;
import vn.hcmut.smartbus.transit.TransitDtos.StationDetail;
import vn.hcmut.smartbus.transit.TransitDtos.StationRoute;
import vn.hcmut.smartbus.transit.TransitQueryService;
import vn.hcmut.smartbus.transit.VehicleRepository;
import vn.hcmut.smartbus.vehicle.VehiclePosition;
import vn.hcmut.smartbus.vehicle.VehiclePositionStore;

class StreamingEtaTest {
    private static final Instant OBSERVED = Instant.ofEpochMilli(1742778000000L);
    private static final VehiclePosition POSITION = new VehiclePosition(
            "DEMO01", 1, 0, 10.7, 106.6, 24, null, OBSERVED, 500, VehiclePosition.Source.SIMULATED);

    private static final String PAYLOAD = """
            {
              "plate":"DEMO01","route_id":1,"direction":0,"observed_at_ms":1742778000000,
              "activation_id":42,"model_code":"rf-v1","status":"ready",
              "stops":[
                {"seq":7,"station_id":101,"minutes":5,"plus_minus_minutes":2.0,"eta_ms":1742778300000,"available":true},
                {"seq":8,"station_id":102,"minutes":null,"eta_ms":null,"available":false}
              ]
            }
            """;

    @Test
    void readsOnlyTheSnapshotForTheCurrentFixAndActivation() {
        var snapshot = new ObjectMapper().readTree(PAYLOAD);
        var parsed = StreamingEtaStore.parse(POSITION, 42, snapshot).orElseThrow();
        assertThat(parsed.eta(7, 101)).isEqualTo(OBSERVED.plusSeconds(300));
        assertThat(parsed.eta(8, 102)).isNull();
        assertThat(StreamingEtaStore.parse(POSITION, 43, snapshot)).isEmpty();
        var older = new ObjectMapper().readTree(PAYLOAD.replace("1742778000000", "1742777990000"));
        assertThat(StreamingEtaStore.parse(POSITION, 42, older)).isEmpty();
    }

    @Test
    void bothReadPathsUseTheSnapshotWithoutRunningInference() {
        var positions = mock(VehiclePositionStore.class);
        var geometry = mock(RouteGeometryService.class);
        var routes = mock(RouteRepository.class);
        var schedules = mock(RouteScheduleRepository.class);
        var transit = mock(TransitQueryService.class);
        var models = mock(ActiveModelProvider.class);
        var redis = mock(StreamingEtaStore.class);
        var route = new Route("01", "Route 1");
        var stops = List.of(new StopOnShape(7, 101, "B", 10.7, 106.6, 1900, true),
                new StopOnShape(8, 102, "C", 10.7, 106.6, 2000, true));
        var app = new AppProperties(null, null, null,
                new AppProperties.Positions("redis", Duration.ofSeconds(120), Duration.ofMinutes(30)), null,
                new AppProperties.Prediction(180, 30, Duration.ofSeconds(15)), null, null);
        when(positions.find("DEMO01")).thenReturn(Optional.of(POSITION));
        when(positions.findOnRoute(1, 0)).thenReturn(List.of(POSITION));
        when(routes.findById(1L)).thenReturn(Optional.of(route));
        when(geometry.get(1, 0)).thenReturn(Optional.of(new DirectionGeometry(1, 0, null, stops)));
        when(transit.stationDetail(101)).thenReturn(new StationDetail(101, "B", "", 10.7, 106.6,
                List.of(new StationRoute(1, "01", "Route 1", 0, "Outbound", "C", 7))));
        when(redis.enabled()).thenReturn(true);
        when(redis.activeId()).thenReturn(OptionalLong.of(42));
        when(redis.find(POSITION, 42)).thenReturn(StreamingEtaStore.parse(POSITION, 42,
                new ObjectMapper().readTree(PAYLOAD)));

        var api = new ArrivalPredictionService(positions, geometry, routes, schedules, transit, models, redis,
                app, Clock.fixed(OBSERVED.plusSeconds(60), ZoneOffset.UTC), mock(VehicleRepository.class));
        var vehicle = api.forVehicle("DEMO01");
        assertThat(vehicle.state()).isEqualTo(VehicleState.OK);
        assertThat(vehicle.stops().getFirst().minutes()).isEqualTo(4);
        assertThat(vehicle.stops().getFirst().plusMinusMinutes()).isEqualTo(2);
        assertThat(vehicle.stops().getLast().state()).isEqualTo(PredictionRules.State.UNAVAILABLE);
        var arrival = api.forStation(101).groups().getFirst().arrivals().getFirst();
        assertThat(arrival.minutes()).isEqualTo(4);
        assertThat(arrival.plusMinusMinutes()).isEqualTo(2);
        verifyNoInteractions(models);
    }
}
