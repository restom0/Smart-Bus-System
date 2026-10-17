package vn.hcmut.smartbus.vehicle;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Random;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import vn.hcmut.smartbus.common.geo.LatLng;
import vn.hcmut.smartbus.transit.Direction;
import vn.hcmut.smartbus.transit.Route;
import vn.hcmut.smartbus.transit.RouteGeometryService;
import vn.hcmut.smartbus.transit.RouteGeometryService.DirectionGeometry;
import vn.hcmut.smartbus.transit.RouteRepository;
import vn.hcmut.smartbus.transit.RouteSchedule;
import vn.hcmut.smartbus.transit.RouteScheduleRepository;
import vn.hcmut.smartbus.transit.Vehicle;
import vn.hcmut.smartbus.transit.VehicleRepository;

/**
 * Demo feed for environments without a live GPS stream: every scheduled trip that should be on the road right
 * now is placed along its direction according to the time since departure. Enable with
 * APP_SIMULATOR_ENABLED=true; positions go through the same store as real ingested fixes.
 */
@Component
@ConditionalOnProperty(name = "smartbus.simulator.enabled", havingValue = "true")
public class VehicleSimulator {

    private static final Logger log = LoggerFactory.getLogger(VehicleSimulator.class);
    private static final ZoneId VIETNAM = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final int MAX_TRIPS_PER_DIRECTION = 12;

    private final RouteRepository routes;
    private final RouteScheduleRepository schedules;
    private final VehicleRepository vehicles;
    private final RouteGeometryService geometry;
    private final VehiclePositionStore store;
    private final List<String> routeCodes;
    private final Clock clock;
    private final Random random = new Random(42);

    public VehicleSimulator(RouteRepository routes, RouteScheduleRepository schedules, VehicleRepository vehicles,
            RouteGeometryService geometry, VehiclePositionStore store, vn.hcmut.smartbus.config.AppProperties properties,
            Clock clock) {
        this.routes = routes;
        this.schedules = schedules;
        this.vehicles = vehicles;
        this.geometry = geometry;
        this.store = store;
        this.routeCodes = properties.simulator().routeCodes();
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${smartbus.simulator.interval:PT10S}", initialDelayString = "PT5S")
    @Transactional(readOnly = true)
    public void tick() {
        Instant now = clock.instant();
        ZonedDateTime local = now.atZone(VIETNAM);
        int published = 0;
        for (Route route : routes.findByCodeIn(routeCodes)) {
            if (!route.isActive()) {
                continue;
            }
            published += simulateRoute(route, now, local);
        }
        log.debug("Simulator published {} positions", published);
    }

    private int simulateRoute(Route route, Instant now, ZonedDateTime local) {
        Duration trip = Duration.ofMinutes(route.typicalTripMinutes());
        List<String> plates = new ArrayList<>(vehicles.findByRouteIdOrderByPlateAsc(route.getId()).stream()
                .map(Vehicle::getPlate).toList());
        List<ActiveTrip> active = new ArrayList<>();
        for (RouteSchedule schedule : schedules.findByRouteIdOrderByDirectionAscDepartureTimeAsc(route.getId())) {
            Instant departure = departureInstant(local.toLocalDate(), schedule.getDepartureTime());
            Duration elapsed = Duration.between(departure, now);
            if (!elapsed.isNegative() && elapsed.compareTo(trip) < 0) {
                active.add(new ActiveTrip(schedule.getDirection(), departure, elapsed));
            }
        }
        active.sort(Comparator.comparing(ActiveTrip::departure));
        int published = 0;
        int[] perDirection = new int[2];
        for (int i = 0; i < active.size(); i++) {
            ActiveTrip activeTrip = active.get(i);
            if (perDirection[activeTrip.direction()]++ >= MAX_TRIPS_PER_DIRECTION) {
                continue;
            }
            DirectionGeometry shape = geometry.get(route.getId(), activeTrip.direction()).orElse(null);
            if (shape == null || shape.shape().lengthM() <= 0) {
                continue;
            }
            double fraction = activeTrip.elapsed().toMillis() / (double) trip.toMillis();
            double distance = fraction * shape.shape().lengthM();
            LatLng point = shape.shape().pointAt(distance);
            double speedKmh = shape.shape().lengthM() / trip.toSeconds() * 3.6 * (0.9 + 0.2 * random.nextDouble());
            String plate = i < plates.size() ? plates.get(i)
                    : "SIM-" + route.getCode() + (activeTrip.direction() == Direction.OUTBOUND ? "-D" : "-V") + (i + 1);
            Instant observedAt = now.minusSeconds(random.nextInt(8));
            store.save(new VehiclePosition(plate, route.getId(), activeTrip.direction(), point.lat(), point.lng(),
                    speedKmh, null, observedAt, distance, VehiclePosition.Source.SIMULATED));
            published++;
        }
        return published;
    }

    private static Instant departureInstant(LocalDate date, LocalTime time) {
        return date.atTime(time).atZone(VIETNAM).toInstant();
    }

    private record ActiveTrip(int direction, Instant departure, Duration elapsed) {
    }
}
