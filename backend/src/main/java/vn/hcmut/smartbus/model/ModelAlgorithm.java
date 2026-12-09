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
    RIDGE("Ridge", ModelVersion.Family.BASELINE),
    BAYESIAN_RIDGE("BayesianRidge", ModelVersion.Family.BASELINE),
    ELASTIC_NET("ElasticNet", ModelVersion.Family.BASELINE),
    DECISION_TREE("DecisionTreeRegressor", ModelVersion.Family.BASELINE),
    SVR("SVR", ModelVersion.Family.BASELINE),
    NYSTROEM_SVR("NystroemLinearSVR", ModelVersion.Family.BASELINE),
    GRADIENT_BOOSTING("GradientBoostingRegressor", ModelVersion.Family.BASELINE),
    HIST_GRADIENT_BOOSTING("HistGradientBoostingRegressor", ModelVersion.Family.BASELINE),
    LIGHTGBM("LGBMRegressor", ModelVersion.Family.BASELINE),
    KNN_REGRESSOR("KNeighborsRegressor", ModelVersion.Family.BASELINE),
    MLP_REGRESSOR("MLPRegressor", ModelVersion.Family.BASELINE),
    SEASONAL_MEDIAN("SeasonalMedianBaseline", ModelVersion.Family.BASELINE);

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
            case RANDOM_FOREST -> structure.isTreeEnsemble() && structure.trees() >= 2 && !structure.hasBaseValues();
            case DECISION_TREE -> structure.isTreeEnsemble() && structure.trees() == 1;
            case GRADIENT_BOOSTING, HIST_GRADIENT_BOOSTING, LIGHTGBM ->
                    structure.isTreeEnsemble() && structure.trees() >= 2 && structure.hasBaseValues();
            case LINEAR_REGRESSION, RIDGE, BAYESIAN_RIDGE, ELASTIC_NET -> !structure.isTreeEnsemble()
                    && !structure.has("SVMRegressor")
                    && !structure.has("Relu") && !structure.has("Tanh") && !structure.has("TopK")
                    && (structure.has("LinearRegressor") || structure.has("MatMul") || structure.has("Gemm"));
            case SVR -> structure.has("SVMRegressor");
            case NYSTROEM_SVR -> !structure.isTreeEnsemble() && !structure.has("SVMRegressor")
                    && (structure.has("Exp") || structure.has("MatMul") || structure.has("Gemm"));
            case MLP_REGRESSOR -> (structure.has("MatMul") || structure.has("Gemm"))
                    && (structure.has("Relu") || structure.has("Tanh") || structure.has("Sigmoid")
                            || structure.has("Gelu"));
            case KNN_REGRESSOR -> structure.has("TopK") || structure.has("CDist");
            case SEASONAL_MEDIAN -> !structure.isTreeEnsemble() && !structure.has("LinearRegressor")
                    && !structure.has("SVMRegressor") && !structure.operators().isEmpty();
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
