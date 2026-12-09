package vn.hcmut.smartbus.vehicle;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.data.redis.core.ScanOptions;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

import vn.hcmut.smartbus.config.AppProperties;
import vn.hcmut.smartbus.transit.Vehicle;

/**
 * One hash per vehicle ({@code smartbus:veh:<plate>}) plus one set of plates per route direction. Keys expire
 * after {@code smartbus.positions.retention}, so buses that stop reporting drop out on their own.
 */
@Component
@ConditionalOnProperty(name = "smartbus.positions.store", havingValue = "redis", matchIfMissing = true)
public class RedisVehiclePositionStore implements VehiclePositionStore {

    private static final String VEHICLE_KEY = "smartbus:veh:";
    private static final String ROUTE_KEY = "smartbus:route-veh:";
    private static final DefaultRedisScript<Long> REMOVE_STALE_MEMBER = new DefaultRedisScript<>("""
            if redis.call('HGET', KEYS[2], 'routeId') ~= ARGV[2]
                    or redis.call('HGET', KEYS[2], 'direction') ~= ARGV[3] then
                return redis.call('SREM', KEYS[1], ARGV[1])
            end
            return 0
            """, Long.class);

    private final StringRedisTemplate redis;
    private final AppProperties properties;

    public RedisVehiclePositionStore(StringRedisTemplate redis, AppProperties properties) {
        this.redis = redis;
        this.properties = properties;
    }

    @Override
    public void save(VehiclePosition position) {
        String key = VEHICLE_KEY + position.key();
        Map<String, String> fields = new HashMap<>();
        fields.put("plate", position.plate());
        fields.put("routeId", Long.toString(position.routeId()));
        fields.put("direction", Integer.toString(position.direction()));
        fields.put("lat", Double.toString(position.lat()));
        fields.put("lng", Double.toString(position.lng()));
        fields.put("speedKmh", Double.toString(position.speedKmh()));
        fields.put("heading", position.heading() == null ? "" : Double.toString(position.heading()));
        fields.put("observedAt", Long.toString(position.observedAt().toEpochMilli()));
        fields.put("distanceAlongM", Double.toString(position.distanceAlongM()));
        fields.put("source", position.source().name());
        redis.opsForHash().putAll(key, fields);
        redis.expire(key, properties.positions().retention());
        String routeKey = routeKey(position.routeId(), position.direction());
        redis.opsForSet().add(routeKey, position.key());
        redis.expire(routeKey, properties.positions().retention());
    }

    @Override
    public Optional<VehiclePosition> find(String plate) {
        Map<Object, Object> fields = redis.opsForHash().entries(VEHICLE_KEY + Vehicle.normalizePlate(plate));
        return fields.isEmpty() ? Optional.empty() : Optional.of(parse(fields));
    }

    @Override
    public List<VehiclePosition> findAll() {
        Map<String, VehiclePosition> positions = new HashMap<>();
        try (var keys = redis.scan(ScanOptions.scanOptions().match(VEHICLE_KEY + "*").count(200).build())) {
            keys.forEachRemaining(key -> {
                Map<Object, Object> fields = redis.opsForHash().entries(key);
                if (!fields.isEmpty()) {
                    positions.put(key, parse(fields));
                }
            });
        }
        return List.copyOf(positions.values());
    }

    @Override
    public List<VehiclePosition> findOnRoute(long routeId, int direction) {
        String routeKey = routeKey(routeId, direction);
        Set<String> plates = redis.opsForSet().members(routeKey);
        List<VehiclePosition> result = new ArrayList<>();
        if (plates == null) {
            return result;
        }
        for (String plate : plates) {
            Optional<VehiclePosition> position = find(plate);
            if (position.isPresent() && position.get().routeId() == routeId && position.get().direction() == direction) {
                result.add(position.get());
            } else {
                // A stream update may have arrived since find(); do not remove the new membership.
                redis.execute(REMOVE_STALE_MEMBER, List.of(routeKey, VEHICLE_KEY + plate), plate,
                        Long.toString(routeId), Integer.toString(direction));
            }
        }
        result.sort(Comparator.comparingDouble(VehiclePosition::distanceAlongM));
        return result;
    }

    private static String routeKey(long routeId, int direction) {
        return ROUTE_KEY + routeId + ":" + direction;
    }

    private static VehiclePosition parse(Map<Object, Object> fields) {
        String heading = String.valueOf(fields.getOrDefault("heading", ""));
        return new VehiclePosition(
                String.valueOf(fields.get("plate")),
                Long.parseLong(String.valueOf(fields.get("routeId"))),
                Integer.parseInt(String.valueOf(fields.get("direction"))),
                Double.parseDouble(String.valueOf(fields.get("lat"))),
                Double.parseDouble(String.valueOf(fields.get("lng"))),
                Double.parseDouble(String.valueOf(fields.get("speedKmh"))),
                heading.isEmpty() ? null : Double.valueOf(heading),
                Instant.ofEpochMilli(Long.parseLong(String.valueOf(fields.get("observedAt")))),
                Double.parseDouble(String.valueOf(fields.get("distanceAlongM"))), parseSource(fields.get("source")));
    }

    private static VehiclePosition.Source parseSource(Object value) {
        try {
            return VehiclePosition.Source.valueOf(String.valueOf(value));
        } catch (IllegalArgumentException ex) {
            return VehiclePosition.Source.UNKNOWN;
        }
    }
}
