package vn.hcmut.smartbus.config;

import java.time.Duration;
import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Application settings under {@code smartbus.*}; see application.yml for defaults and env overrides. */
@ConfigurationProperties(prefix = "smartbus")
public record AppProperties(
        Jwt jwt,
        Cors cors,
        Ingest ingest,
        Positions positions,
        Simulator simulator,
        Prediction prediction,
        Evaluation evaluation,
        Bootstrap bootstrap) {

    public record Jwt(String secret, Duration ttl) {
    }

    public record Cors(List<String> allowedOrigins) {
    }

    /** Shared key for GPS feeds posting to /api/v1/ingest; ingestion is disabled when blank. */
    public record Ingest(String apiKey) {
    }

    /** store: "redis" or "memory"; staleAfter is BR-04 (120 s). */
    public record Positions(String store, Duration staleAfter, Duration retention) {
    }

    /** Demo feed that drives buses along their timetable when no live GPS feed is connected. */
    public record Simulator(boolean enabled, List<String> routeCodes, Duration interval) {
    }

    /** maxMinutes is BR-06 (180); maxStopsAhead caps how many downstream stops one request predicts. */
    public record Prediction(int maxMinutes, int maxStopsAhead, Duration modelRefresh) {
    }

    public record Evaluation(Duration pollInterval) {
    }

    /** Accounts and default models created at startup when absent; blank account values skip creation. */
    public record Bootstrap(String adminUsername, String adminPassword, String scientistUsername,
            String scientistPassword, boolean seedModels) {
    }
}
