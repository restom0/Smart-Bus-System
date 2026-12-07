package vn.hcmut.smartbus.prediction;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.OptionalLong;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vn.hcmut.smartbus.model.ModelActivation;
import vn.hcmut.smartbus.model.ModelActivationRepository;
import vn.hcmut.smartbus.transit.Vehicle;
import vn.hcmut.smartbus.vehicle.VehiclePosition;

/** Reads a Spark snapshot; never substitutes a prediction from another fix or model activation. */
@Component
public class StreamingEtaStore {
    private static final Logger log = LoggerFactory.getLogger(StreamingEtaStore.class);
    private static final String PREFIX = "smartbus:eta:v1:";

    private final StringRedisTemplate redis;
    private final ObjectMapper json;
    private final ModelActivationRepository activations;
    private final boolean enabled;

    public StreamingEtaStore(StringRedisTemplate redis, ObjectMapper json, ModelActivationRepository activations,
            @Value("${smartbus.prediction.streaming:false}") boolean enabled) {
        this.redis = redis;
        this.json = json;
        this.activations = activations;
        this.enabled = enabled;
    }

    public boolean enabled() {
        return enabled;
    }

    public OptionalLong activeId() {
        return activations.findTopByOrderByIdDesc()
                .map(ModelActivation::getId)
                .map(OptionalLong::of)
                .orElseGet(OptionalLong::empty);
    }

    public Optional<Snapshot> find(VehiclePosition position, long activeId) {
        try {
            String payload = redis.opsForValue().get(PREFIX + position.key());
            return payload == null ? Optional.empty() : parse(position, activeId, json.readTree(payload));
        } catch (RuntimeException ex) {
            log.warn("Could not read the streaming ETA for {}", position.plate(), ex);
            return Optional.empty();
        }
    }

    static Optional<Snapshot> parse(VehiclePosition position, long activeId, JsonNode data) {
        String status = data.path("status").asString("");
        String code = data.path("model_code").asString("");
        if ((!status.equals("ready") && !status.equals("no_stop_ahead")) || code.isBlank()
                || !data.path("activation_id").isIntegralNumber()
                || data.path("activation_id").asLong() != activeId
                || !position.key().equals(Vehicle.normalizePlate(data.path("plate").asString("")))
                || data.path("route_id").asLong(-1) != position.routeId()
                || data.path("direction").asInt(-1) != position.direction()
                || data.path("observed_at_ms").asLong(Long.MIN_VALUE) != position.observedAt().toEpochMilli()
                || !data.path("stops").isArray()) {
            return Optional.empty();
        }
        Map<StopKey, Instant> stops = new HashMap<>();
        Map<StopKey, Integer> spreads = new HashMap<>();
        for (JsonNode stop : data.path("stops")) {
            JsonNode eta = stop.path("eta_ms");
            if (stop.path("available").asBoolean(false) && eta.isIntegralNumber()) {
                StopKey key = new StopKey(stop.path("seq").asInt(-1), stop.path("station_id").asLong(-1));
                stops.put(key, Instant.ofEpochMilli(eta.asLong()));
                JsonNode spread = stop.path("plus_minus_minutes");
                if (spread.isNumber() && spread.asDouble() >= 1 && spread.asDouble() <= Integer.MAX_VALUE) {
                    spreads.put(key, spread.asInt());
                }
            }
        }
        return Optional.of(new Snapshot(code, Map.copyOf(stops), Map.copyOf(spreads)));
    }

    record StopKey(int seq, long stationId) {
    }

    record Snapshot(String modelCode, Map<StopKey, Instant> stops, Map<StopKey, Integer> spreads) {
        Instant eta(int seq, long stationId) {
            return stops.get(new StopKey(seq, stationId));
        }

        Integer spread(int seq, long stationId) {
            return spreads.get(new StopKey(seq, stationId));
        }
    }
}
