package vn.hcmut.smartbus.transit;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import vn.hcmut.smartbus.common.geo.LatLng;
import vn.hcmut.smartbus.common.geo.PolylineCodec;
import vn.hcmut.smartbus.common.geo.Shape;

/**
 * Road geometry of each route direction with the position of every stop along it. Both the GPS map-matching
 * and the prediction features ("distance_remaining_m", "stops_remaining") are measured on this shape.
 */
@Service
public class RouteGeometryService {

    private static final Duration CACHE_TTL = Duration.ofMinutes(5);
    private static final int MAX_CACHE_ENTRIES = 2_048;

    private final RouteStopRepository routeStops;
    private final StationRepository stations;
    private final Map<String, CachedGeometry> cache = new ConcurrentHashMap<>();

    public RouteGeometryService(RouteStopRepository routeStops, StationRepository stations) {
        this.routeStops = routeStops;
        this.stations = stations;
    }

    @Transactional(readOnly = true)
    public Optional<DirectionGeometry> get(long routeId, int direction) {
        if (direction != Direction.OUTBOUND && direction != Direction.INBOUND) {
            return Optional.empty();
        }
        String key = routeId + ":" + direction;
        Instant now = Instant.now();
        CachedGeometry cached = cache.get(key);
        if (cached != null && now.isBefore(cached.expiresAt())) {
            return Optional.of(cached.geometry());
        }
        Optional<DirectionGeometry> loaded = load(routeId, direction);
        loaded.ifPresent(geometry -> {
            if (cache.size() >= MAX_CACHE_ENTRIES) {
                cache.entrySet().removeIf(entry -> !now.isBefore(entry.getValue().expiresAt()));
                if (cache.size() >= MAX_CACHE_ENTRIES) {
                    cache.clear();
                }
            }
            cache.put(key, new CachedGeometry(geometry, now.plus(CACHE_TTL)));
        });
        return loaded;
    }

    private record CachedGeometry(DirectionGeometry geometry, Instant expiresAt) {
    }

    public void invalidate(long routeId) {
        cache.remove(routeId + ":" + Direction.OUTBOUND);
        cache.remove(routeId + ":" + Direction.INBOUND);
    }

    public void invalidateAll() {
        cache.clear();
    }

    private Optional<DirectionGeometry> load(long routeId, int direction) {
        List<RouteStop> stops = routeStops.findByRouteIdAndDirectionOrderBySeqAsc(routeId, direction);
        if (stops.isEmpty()) {
            return Optional.empty();
        }
        Map<Long, Station> byId = stations.findAllById(stops.stream().map(RouteStop::getStationId).toList())
                .stream().collect(Collectors.toMap(Station::getId, Function.identity()));
        List<LatLng> points = new ArrayList<>();
        List<Integer> stopPointIndex = new ArrayList<>();
        for (RouteStop stop : stops) {
            Station station = byId.get(stop.getStationId());
            List<LatLng> segment = PolylineCodec.decode(stop.getPathFromPrev());
            if (segment.isEmpty() && station != null) {
                segment = List.of(new LatLng(station.getLat(), station.getLng()));
            }
            for (LatLng point : segment) {
                if (points.isEmpty() || !points.getLast().equals(point)) {
                    points.add(point);
                }
            }
            stopPointIndex.add(points.size() - 1);
        }
        Shape shape = new Shape(points);
        List<StopOnShape> stopsOnShape = new ArrayList<>();
        for (int i = 0; i < stops.size(); i++) {
            RouteStop stop = stops.get(i);
            Station station = byId.get(stop.getStationId());
            if (station == null) {
                continue;
            }
            double distance = shape.distanceAtVertex(stopPointIndex.get(i));
            stopsOnShape.add(new StopOnShape(stop.getSeq(), station.getId(), station.getName(), station.getLat(),
                    station.getLng(), distance, station.isActive()));
        }
        stopsOnShape.sort(Comparator.comparingInt(StopOnShape::seq));
        return Optional.of(new DirectionGeometry(routeId, direction, shape, List.copyOf(stopsOnShape)));
    }

    public record StopOnShape(int seq, long stationId, String name, double lat, double lng, double distanceM,
            boolean active) {
    }

    public record DirectionGeometry(long routeId, int direction, Shape shape, List<StopOnShape> stops) {

        /** Seq of the last stop the vehicle has reached at {@code distanceAlongM} (0 before the first stop). */
        public int lastPassedSeq(double distanceAlongM) {
            int passed = 0;
            for (StopOnShape stop : stops) {
                if (stop.distanceM() <= distanceAlongM + 15) {
                    passed = stop.seq();
                }
            }
            return passed;
        }

        public Optional<StopOnShape> stop(long stationId) {
            return stops.stream().filter(stop -> stop.stationId() == stationId).findFirst();
        }
    }
}
