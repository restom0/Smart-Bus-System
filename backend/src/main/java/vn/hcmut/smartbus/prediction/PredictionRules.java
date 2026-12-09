package vn.hcmut.smartbus.prediction;

import java.time.Duration;
import java.time.Instant;

/** Display rules BR-03, BR-05 and BR-06 applied to one model output. */
public final class PredictionRules {

    private PredictionRules() {
    }

    public enum State {
        /** Show {@code minutes} and the ETA. */
        MINUTES,
        /** BR-05: less than one minute away — "Xe sắp đến", never "0 phút". */
        ARRIVING,
        /** BR-06: negative, non-finite or above the cap — "Chưa thể dự đoán". */
        UNAVAILABLE
    }

    public record Estimate(State state, Integer minutes, Instant eta) {
    }

    /**
     * BR-03: ETA = observation time + predicted minutes; waiting minutes = ETA − display time, rounded to the
     * nearest minute.
     */
    public static Estimate apply(double modelMinutes, Instant observedAt, Instant now, int maxMinutes) {
        if (!Double.isFinite(modelMinutes) || modelMinutes < 0 || modelMinutes > maxMinutes) {
            return new Estimate(State.UNAVAILABLE, null, null);
        }
        Instant eta = observedAt.plusMillis(Math.round(modelMinutes * 60_000));
        return display(eta, now);
    }

    static Estimate fromSnapshot(Instant eta, Instant now) {
        return eta == null || eta.isBefore(now) ? new Estimate(State.UNAVAILABLE, null, null) : display(eta, now);
    }

    private static Estimate display(Instant eta, Instant now) {
        double waitSeconds = Duration.between(now, eta).toMillis() / 1000.0;
        if (waitSeconds < 60) {
            return new Estimate(State.ARRIVING, null, eta);
        }
        return new Estimate(State.MINUTES, (int) Math.round(waitSeconds / 60.0), eta);
    }
}
