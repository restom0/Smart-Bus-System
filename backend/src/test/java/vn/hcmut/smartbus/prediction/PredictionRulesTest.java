package vn.hcmut.smartbus.prediction;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.ZoneId;
import java.util.List;

import org.junit.jupiter.api.Test;

import vn.hcmut.smartbus.prediction.PredictionDtos.StopPrediction;
import vn.hcmut.smartbus.transit.RouteGeometryService.StopOnShape;

class PredictionRulesTest {

    private static final ZoneId VN = ZoneId.of("Asia/Ho_Chi_Minh");

    private static Instant at(String localTime) {
        return java.time.LocalDate.of(2026, 10, 3).atTime(java.time.LocalTime.parse(localTime)).atZone(VN).toInstant();
    }

    /** AC-07 / BR-03. */
    @Test
    void etaIsObservationPlusPredictionAndWaitIsRounded() {
        PredictionRules.Estimate estimate = PredictionRules.apply(10, at("08:00:00"), at("08:01:00"), 180);
        assertThat(estimate.state()).isEqualTo(PredictionRules.State.MINUTES);
        assertThat(estimate.minutes()).isEqualTo(9);
        assertThat(estimate.eta().atZone(VN).toLocalTime().toString()).isEqualTo("08:10");
    }

    /** AC-09 / BR-05: never "0 phút". */
    @Test
    void underOneMinuteIsArriving() {
        PredictionRules.Estimate estimate = PredictionRules.apply(25 / 60.0, at("08:00:00"), at("08:00:00"), 180);
        assertThat(estimate.state()).isEqualTo(PredictionRules.State.ARRIVING);
        assertThat(estimate.minutes()).isNull();
    }

    /** AC-10 / BR-06. */
    @Test
    void negativeOrTooLargeOrNonFiniteCannotBePredicted() {
        assertThat(PredictionRules.apply(-2, at("08:00:00"), at("08:00:00"), 180).state())
                .isEqualTo(PredictionRules.State.UNAVAILABLE);
        assertThat(PredictionRules.apply(181, at("08:00:00"), at("08:00:00"), 180).state())
                .isEqualTo(PredictionRules.State.UNAVAILABLE);
        assertThat(PredictionRules.apply(Double.NaN, at("08:00:00"), at("08:00:00"), 180).state())
                .isEqualTo(PredictionRules.State.UNAVAILABLE);
        assertThat(PredictionRules.apply(7, at("08:00:00"), at("08:00:00"), 180).minutes()).isEqualTo(7);
    }

    /** AC-10 / UC-03 4a: one model call for several stops; a bad value blanks only its own stop. */
    @Test
    void badValueInABatchOnlyAffectsItsStop() {
        List<StopOnShape> stops = List.of(
                new StopOnShape(3, 31, "Trạm A", 10.770, 106.690, 500, true),
                new StopOnShape(4, 41, "Trạm B", 10.775, 106.695, 900, true),
                new StopOnShape(5, 51, "Trạm C", 10.780, 106.700, 1300, true));
        List<StopPrediction> result = ArrivalPredictionService.stopPredictions(stops,
                new float[] {Float.NaN, 7f, -1f}, at("08:00:00"), at("08:00:00"), 180);
        assertThat(result).extracting(StopPrediction::state).containsExactly(PredictionRules.State.UNAVAILABLE,
                PredictionRules.State.MINUTES, PredictionRules.State.UNAVAILABLE);
        assertThat(result.get(0).message()).isEqualTo("Chưa thể dự đoán");
        assertThat(result.get(0).minutes()).isNull();
        assertThat(result.get(1).minutes()).isEqualTo(7);
        assertThat(result.get(1).eta()).isEqualTo("08:07");
        assertThat(result.get(1).etaAt()).isEqualTo(at("08:07:00"));
        assertThat(result.get(0).etaAt()).isNull();
        assertThat(result.get(2).stationName()).isEqualTo("Trạm C");
    }
}
