package vn.hcmut.smartbus.prediction;

import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Features the prediction service can compute for a (vehicle, stop) pair. FR-11 rejects model packages that
 * ask for anything else. Must match {@code smartbus_ml.features} in the training pipeline.
 */
public final class FeatureCatalog {

    public static final List<String> FEATURES = List.of(
            "route_id", "direction", "stops_remaining", "distance_remaining_m", "hour", "weekday",
            "minute_of_day", "speed_kmh");

    /** Label column of test sets: minutes until the vehicle reaches the stop. */
    public static final String LABEL = "minutes_to_arrival";
    public static final String TRIP_ID = "trip_id";
    public static final String OBSERVED_AT = "observed_at";
    public static final String SERVICE_DATE = "service_date";

    public static final ZoneId LOCAL_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    /**
     * Fixed inputs used to smoke-test a model before it is stored or activated (FR-11 "chạy thử trên mẫu đầu
     * vào chuẩn", UC-09 step 4).
     */
    public static final List<Map<String, Double>> STANDARD_SAMPLE = List.of(
            sample(1, 0, 1, 450, 7, 0, 425, 18),
            sample(1, 0, 6, 3_200, 8, 2, 510, 14),
            sample(3, 1, 12, 7_800, 12, 4, 735, 21),
            sample(56, 0, 3, 1_150, 17, 1, 1_050, 9),
            sample(19, 1, 20, 12_500, 21, 6, 1_290, 27));

    private FeatureCatalog() {
    }

    public static Map<String, Double> values(long routeId, int direction, int stopsRemaining,
            double distanceRemainingM, Instant observedAt, double speedKmh) {
        ZonedDateTime local = observedAt.atZone(LOCAL_ZONE);
        return sample(routeId, direction, stopsRemaining, distanceRemainingM, local.getHour(),
                local.getDayOfWeek().getValue() - 1, local.getHour() * 60 + local.getMinute(), speedKmh);
    }

    public static float[] row(Map<String, Double> values, List<String> features) {
        float[] row = new float[features.size()];
        for (int i = 0; i < features.size(); i++) {
            row[i] = values.get(features.get(i)).floatValue();
        }
        return row;
    }

    private static Map<String, Double> sample(double routeId, double direction, double stopsRemaining,
            double distanceRemainingM, double hour, double weekday, double minuteOfDay, double speedKmh) {
        Map<String, Double> values = new LinkedHashMap<>();
        values.put("route_id", routeId);
        values.put("direction", direction);
        values.put("stops_remaining", stopsRemaining);
        values.put("distance_remaining_m", distanceRemainingM);
        values.put("hour", hour);
        values.put("weekday", weekday);
        values.put("minute_of_day", minuteOfDay);
        values.put("speed_kmh", speedKmh);
        return values;
    }
}
