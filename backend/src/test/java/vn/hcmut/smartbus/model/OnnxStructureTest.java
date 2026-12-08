package vn.hcmut.smartbus.model;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import org.junit.jupiter.api.Test;

/** F1 of the 13/10 review: what a package is follows from its ONNX graph, not from the names in metadata.json. */
class OnnxStructureTest {

    private static final Map<ModelAlgorithm, String> FIXTURES = Map.of(
            ModelAlgorithm.RANDOM_FOREST, "rf.zip",
            ModelAlgorithm.DECISION_TREE, "dt.zip",
            ModelAlgorithm.LINEAR_REGRESSION, "lr.zip",
            ModelAlgorithm.SVR, "svr.zip");

    @Test
    void readsTheStructureOfEveryExportedAlgorithm() throws IOException {
        OnnxStructure forest = OnnxStructure.parse(onnx("rf.zip"));
        assertThat(forest.isTreeEnsemble()).isTrue();
        assertThat(forest.trees()).isGreaterThan(1);
        assertThat(OnnxStructure.parse(onnx("dt.zip")).trees()).isEqualTo(1);
        assertThat(OnnxStructure.parse(onnx("lr.zip")).has("LinearRegressor")).isTrue();
        assertThat(OnnxStructure.parse(onnx("svr.zip")).has("SVMRegressor")).isTrue();
    }

    @Test
    void eachAlgorithmAcceptsOnlyItsOwnStructure() throws IOException {
        java.util.Set<ModelAlgorithm> linearHeads = java.util.EnumSet.of(
                ModelAlgorithm.LINEAR_REGRESSION, ModelAlgorithm.RIDGE, ModelAlgorithm.BAYESIAN_RIDGE,
                ModelAlgorithm.ELASTIC_NET);
        for (ModelAlgorithm algorithm : ModelAlgorithm.values()) {
            for (Map.Entry<ModelAlgorithm, String> fixture : FIXTURES.entrySet()) {
                boolean expected = fixture.getKey() == algorithm
                        || (fixture.getKey() == ModelAlgorithm.LINEAR_REGRESSION && linearHeads.contains(algorithm));
                assertThat(algorithm.structureProblem(OnnxStructure.parse(onnx(fixture.getValue()))).isEmpty())
                        .as("%s on %s", algorithm, fixture.getValue())
                        .isEqualTo(expected);
            }
        }
    }

    @Test
    void algorithmNamesAreNormalisedAndOutsideNamesAreUnknown() {
        assertThat(ModelAlgorithm.of("RandomForestRegressor")).contains(ModelAlgorithm.RANDOM_FOREST);
        assertThat(ModelAlgorithm.of("random_forest_regressor")).contains(ModelAlgorithm.RANDOM_FOREST);
        assertThat(ModelAlgorithm.of("Linear Regression")).contains(ModelAlgorithm.LINEAR_REGRESSION);
        assertThat(ModelAlgorithm.of("GradientBoostingRegressor")).contains(ModelAlgorithm.GRADIENT_BOOSTING);
        assertThat(ModelAlgorithm.of("CatBoostRegressor")).isEmpty();
        assertThat(ModelAlgorithm.of(null)).isEmpty();
    }

    @Test
    void bytesThatAreNotAModelAreRejected() {
        assertThatThrownBy(() -> OnnxStructure.parse("not a model".getBytes(StandardCharsets.UTF_8)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> OnnxStructure.parse(new byte[0])).isInstanceOf(IllegalArgumentException.class);
    }

    static byte[] onnx(String fixture) throws IOException {
        try (InputStream in = OnnxStructureTest.class.getResourceAsStream("/fixtures/" + fixture);
                ZipInputStream zip = new ZipInputStream(in)) {
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                if (entry.getName().equals("model.onnx")) {
                    return zip.readAllBytes();
                }
            }
        }
        throw new IllegalStateException("No model.onnx in " + fixture);
    }
}
