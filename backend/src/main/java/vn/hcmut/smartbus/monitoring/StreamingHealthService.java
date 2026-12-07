package vn.hcmut.smartbus.monitoring;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import vn.hcmut.smartbus.vehicle.VehiclePosition;
import vn.hcmut.smartbus.vehicle.VehiclePositionStore;

/**
 * P1-7 (C4 Streaming & Drift Monitor): aggregates Big Data streaming telemetry (micro-batch latency, event-time skew,
 * watermark late drops, DLQ corrupt counts, status shares, and mart_prediction_drift alerts) for the Admin and Data
 * Scientist consoles.
 */
@Service
public class StreamingHealthService {

    public record RouteDriftRow(long routeId, String routeCode, double maeMin, double baselineMaeMin,
            double maeDriftMin, int sampleCount, boolean driftAlert, List<Double> recentMaeSeries) {
    }

    public record StreamingHealthSnapshot(
            Instant generatedAt,
            String sourceMode,
            int activeVehicles,
            double inputRowsPerSec,
            double processedRowsPerSec,
            double triggerLatencyP50Ms,
            double triggerLatencyP95Ms,
            double eventSkewP50Sec,
            double eventSkewP95Sec,
            long watermarkLateDrops,
            long dlqCorruptCount,
            long duplicateFilteredCount,
            double okShare,
            double offRouteShare,
            double unknownVehicleShare,
            boolean anyDriftAlert,
            String driftRecommendation,
            List<RouteDriftRow> routeDrift) {
    }

    private final VehiclePositionStore positions;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final String metricsDir;

    public StreamingHealthService(VehiclePositionStore positions, ObjectMapper objectMapper, Clock clock,
            @Value("${smartbus.streaming.metrics-dir:}") String metricsDir) {
        this.positions = positions;
        this.objectMapper = objectMapper;
        this.clock = clock;
        this.metricsDir = metricsDir == null ? "" : metricsDir.trim();
    }

    public StreamingHealthSnapshot currentHealth() {
        List<VehiclePosition> live = positions.findAll();
        int activeCount = live.size();
        Path summaryFile = resolveMetricsSummary();
        if (summaryFile != null && Files.isRegularFile(summaryFile)) {
            try {
                Map<String, Object> raw = objectMapper.readValue(Files.readString(summaryFile),
                        new TypeReference<Map<String, Object>>() {});
                return fromSummaryMap(raw, activeCount);
            } catch (Exception ignored) {
                // Fall back to live-store baseline snapshot below.
            }
        }
        return new StreamingHealthSnapshot(
                clock.instant(),
                "LIVE_STORE_FALLBACK",
                activeCount,
                activeCount > 0 ? Math.round(activeCount / 10.0 * 10.0) / 10.0 : 0.0,
                activeCount > 0 ? Math.round(activeCount / 10.0 * 10.0) / 10.0 : 0.0,
                0.0,
                0.0,
                0.0,
                0.0,
                0L,
                0L,
                0L,
                1.0,
                0.0,
                0.0,
                false,
                null,
                List.of());
    }

    private Path resolveMetricsSummary() {
        List<Path> candidates = List.of(
                metricsDir.isEmpty() ? Path.of("out/metrics/streaming_summary.json") : Path.of(metricsDir, "streaming_summary.json"),
                Path.of("../bigdata/results/streaming_summary.json"),
                Path.of("bigdata/results/streaming_summary.json"));
        for (Path p : candidates) {
            if (Files.isRegularFile(p)) {
                return p;
            }
        }
        return null;
    }

    @SuppressWarnings("unchecked")
    private StreamingHealthSnapshot fromSummaryMap(Map<String, Object> raw, int activeCount) {
        List<RouteDriftRow> driftRows = List.of();
        Object rawDrift = raw.get("route_drift");
        if (rawDrift instanceof List<?> list) {
            driftRows = list.stream()
                    .filter(Map.class::isInstance)
                    .map(item -> {
                        Map<String, Object> m = (Map<String, Object>) item;
                        List<Double> series = List.of();
                        if (m.get("recent_mae_series") instanceof List<?> s) {
                            series = s.stream().filter(Number.class::isInstance)
                                    .map(n -> ((Number) n).doubleValue()).toList();
                        }
                        return new RouteDriftRow(
                                asLong(m.get("route_id"), 0L),
                                String.valueOf(m.getOrDefault("route_code", "")),
                                asDouble(m.get("mae_min"), 0.0),
                                asDouble(m.get("baseline_mae_min"), 0.0),
                                asDouble(m.get("mae_drift_min"), 0.0),
                                (int) asLong(m.get("sample_count"), 0L),
                                Boolean.TRUE.equals(m.get("drift_alert")),
                                series);
                    })
                    .toList();
        }
        boolean anyAlert = driftRows.stream().anyMatch(RouteDriftRow::driftAlert)
                || Boolean.TRUE.equals(raw.get("any_drift_alert"));
        String rec = anyAlert
                ? "Phát hiện độ lệch MAE > 3,0 phút trên một số tuyến. Khuyến nghị huấn luyện lại mô hình hoặc khôi phục phiên bản trước."
                : null;
        return new StreamingHealthSnapshot(
                clock.instant(),
                String.valueOf(raw.getOrDefault("source_mode", "SPARK_METRICS")),
                activeCount,
                asDouble(raw.get("input_rows_per_sec"), 0.0),
                asDouble(raw.get("processed_rows_per_sec"), 0.0),
                asDouble(raw.get("trigger_latency_p50_ms"), 0.0),
                asDouble(raw.get("trigger_latency_p95_ms"), 0.0),
                asDouble(raw.get("event_skew_p50_sec"), 0.0),
                asDouble(raw.get("event_skew_p95_sec"), 0.0),
                asLong(raw.get("watermark_late_drops"), 0L),
                asLong(raw.get("dlq_corrupt_count"), 0L),
                asLong(raw.get("duplicate_filtered_count"), 0L),
                asDouble(raw.get("ok_share"), 1.0),
                asDouble(raw.get("off_route_share"), 0.0),
                asDouble(raw.get("unknown_vehicle_share"), 0.0),
                anyAlert,
                rec,
                driftRows);
    }

    private static double asDouble(Object val, double fallback) {
        return val instanceof Number n && Double.isFinite(n.doubleValue()) ? n.doubleValue() : fallback;
    }

    private static long asLong(Object val, long fallback) {
        return val instanceof Number n ? n.longValue() : fallback;
    }
}
