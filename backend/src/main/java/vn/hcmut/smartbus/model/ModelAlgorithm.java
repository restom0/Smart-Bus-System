package vn.hcmut.smartbus.model;

import java.util.Arrays;
import java.util.Locale;
import java.util.Optional;
import java.util.stream.Collectors;

/**
 * Algorithms the training pipeline exports (smartbus_ml.train.CATALOG). The family of a package follows from its
 * algorithm and the ONNX graph has to have that algorithm's structure, so editing metadata.json cannot turn a
 * baseline into a Random Forest (FR-09, FR-11) or one baseline into several (FR-12).
 */
public enum ModelAlgorithm {

    RANDOM_FOREST("RandomForestRegressor", ModelVersion.Family.RANDOM_FOREST),
    LINEAR_REGRESSION("LinearRegression", ModelVersion.Family.BASELINE),
    DECISION_TREE("DecisionTreeRegressor", ModelVersion.Family.BASELINE),
    SVR("SVR", ModelVersion.Family.BASELINE);

    private final String label;
    private final ModelVersion.Family family;

    ModelAlgorithm(String label, ModelVersion.Family family) {
        this.label = label;
        this.family = family;
    }

    public String label() {
        return label;
    }

    public ModelVersion.Family family() {
        return family;
    }

    /** "RandomForestRegressor", "random_forest_regressor" and "Random Forest Regressor" are the same algorithm. */
    public static Optional<ModelAlgorithm> of(String name) {
        String key = key(name);
        return Arrays.stream(values()).filter(algorithm -> key(algorithm.label).equals(key)).findFirst();
    }

    /** Comparable identifier for any algorithm name, also for names outside the catalogue. */
    public static String key(String name) {
        return name == null ? "" : name.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
    }

    public static String catalogue() {
        return Arrays.stream(values()).map(ModelAlgorithm::label).collect(Collectors.joining(", "));
    }

    /** Why the graph is not a model of this algorithm, or empty when it is. */
    public Optional<String> structureProblem(OnnxStructure structure) {
        boolean matches = switch (this) {
            case RANDOM_FOREST -> structure.isTreeEnsemble() && structure.trees() >= 2;
            case DECISION_TREE -> structure.isTreeEnsemble() && structure.trees() == 1;
            case LINEAR_REGRESSION -> !structure.isTreeEnsemble() && !structure.has("SVMRegressor")
                    && (structure.has("LinearRegressor") || structure.has("MatMul") || structure.has("Gemm"));
            case SVR -> structure.has("SVMRegressor");
        };
        if (matches) {
            return Optional.empty();
        }
        String found = structure.isTreeEnsemble()
                ? "tập hợp " + structure.trees() + " cây"
                : String.join(", ", structure.operators().keySet());
        return Optional.of("Cấu trúc ONNX (" + found + ") không phải mô hình " + label);
    }
}
