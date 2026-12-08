package vn.hcmut.smartbus.prediction;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;

import org.junit.jupiter.api.Test;

import vn.hcmut.smartbus.model.ModelVersion;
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

    /** BR-08 & BR-09: Random Forest MINUTES predictions carry ± spread and nearest scheduled stop reference. */
    @Test
    void randomForestPopulatesPlusMinusAndScheduledReferenceWhileBaselinesDoNot() {
        List<StopOnShape> stops = List.of(
                new StopOnShape(1, 11, "Trạm 1", 10.770, 106.690, 2_000, true),
                new StopOnShape(2, 21, "Trạm 2", 10.775, 106.695, 4_000, true));
        ActiveModelProvider.LoadedModel rf = new ActiveModelProvider.LoadedModel(
                1L, "rf-1", ModelVersion.Family.RANDOM_FOREST, 2.2, null);
        ActiveModelProvider.LoadedModel lr = new ActiveModelProvider.LoadedModel(
                2L, "lr-1", ModelVersion.Family.BASELINE, null, null);
        List<LocalTime> departures = List.of(LocalTime.of(7, 50), LocalTime.of(8, 0), LocalTime.of(8, 15));

        List<StopPrediction> rfStops = ArrivalPredictionService.stopPredictions(
                stops, new float[] {0.4f, 10f}, at("08:00:00"), at("08:00:00"), 180, rf, departures, 10_000);
        // Stop 1 is ARRIVING (< 1 min) -> no ± spread per BR-09
        assertThat(rfStops.get(0).state()).isEqualTo(PredictionRules.State.ARRIVING);
        assertThat(rfStops.get(0).plusMinusMinutes()).isNull();
        // Stop 2 is MINUTES on Random Forest -> ± spread >= 1 and scheduledEta populated
        assertThat(rfStops.get(1).state()).isEqualTo(PredictionRules.State.MINUTES);
        assertThat(rfStops.get(1).plusMinusMinutes()).isEqualTo(2);
        assertThat(rfStops.get(1).scheduledEta()).isEqualTo("08:12");

        List<StopPrediction> lrStops = ArrivalPredictionService.stopPredictions(
                stops, new float[] {0.4f, 10f}, at("08:00:00"), at("08:00:00"), 180, lr, departures, 10_000);
        assertThat(lrStops.get(1).plusMinusMinutes()).isNull();
    }

    /**
     * AC-28 / AC-29 as amended for BR-09: N = max(1, round(half of the trees' P10-P90 + conformal q80 offset)).
     * The submitted spec had no offset; with the offset of the 22/03/2025 model (2.48) the examples become ± 4 and ± 3.
     */
    @Test
    void plusMinusAddsTheConformalOffsetToTheTreeHalfWidth() {
        PredictionRules.Estimate nine = PredictionRules.apply(9, at("08:00:00"), at("08:00:00"), 180);
        ActiveModelProvider.LoadedModel calibrated = new ActiveModelProvider.LoadedModel(
                1L, "rf-1", ModelVersion.Family.RANDOM_FOREST, null, 2.48, null);
        ActiveModelProvider.LoadedModel uncalibrated = new ActiveModelProvider.LoadedModel(
                2L, "rf-2", ModelVersion.Family.RANDOM_FOREST, null, null, null);

        assertThat(ArrivalPredictionService.plusMinusMinutes(nine, calibrated, (11 - 7) / 2.0)).isEqualTo(4);
        assertThat(ArrivalPredictionService.plusMinusMinutes(nine, calibrated, (9.3 - 8.9) / 2.0)).isEqualTo(3);
        // Without an offset in metadata.json the submitted rule applies, including the minimum of 1.
        assertThat(ArrivalPredictionService.plusMinusMinutes(nine, uncalibrated, (11 - 7) / 2.0)).isEqualTo(2);
        assertThat(ArrivalPredictionService.plusMinusMinutes(nine, uncalibrated, (9.3 - 8.9) / 2.0)).isEqualTo(1);
    }
}
