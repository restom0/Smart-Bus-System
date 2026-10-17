package vn.hcmut.smartbus.evaluation;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;

import org.junit.jupiter.api.Test;

import vn.hcmut.smartbus.evaluation.EvaluationDtos.ComparisonRow;
import vn.hcmut.smartbus.model.ModelVersion.Family;

/** F6 of the 13/10 review: the comparison needs three baseline algorithms, not three baseline rows. */
class BaselineMethodsTest {

    @Test
    void versionsOfOneAlgorithmCountOnce() {
        assertThat(EvaluationService.baselineMethods(List.of(
                row("RandomForestRegressor", Family.RANDOM_FOREST),
                row("LinearRegression", Family.BASELINE),
                row("linear_regression", Family.BASELINE),
                row("Linear Regression", Family.BASELINE)))).isEqualTo(1);
    }

    @Test
    void differentAlgorithmsCountSeparately() {
        assertThat(EvaluationService.baselineMethods(List.of(
                row("RandomForestRegressor", Family.RANDOM_FOREST),
                row("LinearRegression", Family.BASELINE),
                row("DecisionTreeRegressor", Family.BASELINE),
                row("SVR", Family.BASELINE),
                row("SVR", Family.BASELINE)))).isEqualTo(3);
    }

    private static ComparisonRow row(String algorithm, Family family) {
        return new ComparisonRow(1, "code", algorithm, family, 1.0, 1.5, 0.9, 400, false, Instant.EPOCH);
    }
}
