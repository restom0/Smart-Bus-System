package vn.hcmut.smartbus.vehicle;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import vn.hcmut.smartbus.common.ApiException;
import vn.hcmut.smartbus.config.AppProperties;
import vn.hcmut.smartbus.transit.Direction;
import vn.hcmut.smartbus.transit.RouteGeometryService;
import vn.hcmut.smartbus.transit.RouteGeometryService.StopOnShape;
import vn.hcmut.smartbus.transit.TransitQueryService;

@RestController
@RequestMapping("/api/v1")
public class VehicleController {

    private final PositionIngestService ingest;
    private final VehiclePositionStore store;
    private final RouteGeometryService geometry;
    private final TransitQueryService transit;
    private final AppProperties properties;
    private final Clock clock;

    public VehicleController(PositionIngestService ingest, VehiclePositionStore store, RouteGeometryService geometry,
            TransitQueryService transit, AppProperties properties, Clock clock) {
        this.ingest = ingest;
        this.store = store;
        this.geometry = geometry;
        this.transit = transit;
        this.properties = properties;
        this.clock = clock;
    }

    /** GPS feed endpoint, protected by the shared X-Api-Key (disabled when APP_INGEST_API_KEY is empty). */
    @PostMapping("/ingest/positions")
    public PositionIngestService.IngestResult ingest(@RequestHeader(value = "X-Api-Key", required = false) String apiKey,
            @RequestBody IngestRequest request) {
        String expected = properties.ingest().apiKey();
        if (expected == null || expected.isBlank() || apiKey == null
                || !MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), apiKey.getBytes(StandardCharsets.UTF_8))) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "INVALID_API_KEY", "API key không hợp lệ", List.of());
        }
        List<PositionIngestService.Waypoint> waypoints = request == null || request.waypoints() == null
                ? List.of()
                : request.waypoints();
        if (waypoints.size() > 5_000) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "BATCH_TOO_LARGE",
                    "Tối đa 5000 bản ghi GPS mỗi lần gửi", List.of());
        }
        return ingest.ingest(waypoints);
    }

    /** FR-04: vehicles currently running on a direction of the route. */
    @GetMapping("/routes/{routeId}/vehicles")
    public List<LiveVehicle> vehiclesOnRoute(@PathVariable long routeId, @RequestParam int direction) {
        if (direction != Direction.OUTBOUND && direction != Direction.INBOUND) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_REQUEST", "Chiều tuyến phải là 0 hoặc 1", List.of());
        }
        transit.activeRoute(routeId);
        Instant now = clock.instant();
        Duration staleAfter = properties.positions().staleAfter();
        List<StopOnShape> stops = geometry.get(routeId, direction).map(g -> g.stops()).orElse(List.of());
        return store.findOnRoute(routeId, direction).stream()
                .map(position -> {
                    StopOnShape next = stops.stream()
                            .filter(stop -> stop.active() && stop.distanceM() > position.distanceAlongM() + 15)
                            .findFirst().orElse(null);
                    boolean stale = Duration.between(position.observedAt(), now).compareTo(staleAfter) > 0;
                    return new LiveVehicle(position.plate(), position.direction(), position.lat(), position.lng(),
                            Math.round(position.speedKmh() * 10) / 10.0, position.observedAt(), stale,
                            next == null ? null : next.seq(), next == null ? null : next.name(),
                            position.observedAt().plus(staleAfter), position.source());
                })
                .toList();
    }

    public record IngestRequest(List<PositionIngestService.Waypoint> waypoints) {
    }

    public record LiveVehicle(String plate, int direction, double lat, double lng, double speedKmh, Instant observedAt,
            boolean stale, Integer nextStopSeq, String nextStopName, Instant validUntil, VehiclePosition.Source source) {
    }
}
