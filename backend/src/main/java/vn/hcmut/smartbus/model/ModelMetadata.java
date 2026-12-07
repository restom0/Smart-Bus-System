package vn.hcmut.smartbus.model;

import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * metadata.json of a model package (FR-11), written by {@code smartbus_ml.export}. The family follows from the
 * algorithm ({@link ModelAlgorithm}); a declared "family" must agree with it. Optional: model_file (default
 * model.onnx), trips_file (default trips.txt: train and validation trip ids, one per line, required in the package)
 * and trips_sha256 (SHA-256 of that file as exported by the pipeline).
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record ModelMetadata(
        String version,
        String algorithm,
        String family,
        String task,
        List<String> features,
        @JsonProperty("output_unit") String outputUnit,
        @JsonProperty("data_version") String dataVersion,
        @JsonProperty("pipeline_version") String pipelineVersion,
        @JsonProperty("model_file") String modelFile,
        @JsonProperty("trips_file") String tripsFile,
        @JsonProperty("trips_sha256") String tripsSha256,
        @JsonProperty("trained_at") String trainedAt,
        @JsonProperty("hyperparameters") Map<String, Object> hyperparameters,
        @JsonProperty("validation") Map<String, Object> validation,
        @JsonProperty("train_samples") Integer trainSamples,
        @JsonProperty("library_versions") Map<String, String> libraryVersions) {

    public String modelFileOrDefault() {
        return modelFile == null || modelFile.isBlank() ? "model.onnx" : modelFile;
    }

    public String tripsFileOrDefault() {
        return tripsFile == null || tripsFile.isBlank() ? "trips.txt" : tripsFile;
    }
}
