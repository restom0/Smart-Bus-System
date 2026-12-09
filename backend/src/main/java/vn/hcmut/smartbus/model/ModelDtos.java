package vn.hcmut.smartbus.model;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import vn.hcmut.smartbus.evaluation.EvaluationDtos.JobRow;

public final class ModelDtos {

    private ModelDtos() {
    }

    public record Check(String label, boolean passed, String detail) {
    }

    /** Result of an upload: all FR-11 checks, and the stored model when every check passed. */
    public record ImportResult(String fileName, long sizeBytes, boolean accepted, List<Check> checks,
            ModelSummary model, String evaluationNote) {
    }

    /**
     * Background upload (UC-07): {@code ahead} is the number of packages before this one while it is queued;
     * {@code result} is set when the status is DONE, {@code error} when it is FAILED.
     */
    public record UploadJob(String id, String fileName, long sizeBytes, ModelUploadJobs.Status status, Integer ahead,
            Instant queuedAt, Instant startedAt, Instant finishedAt, ImportResult result, String error) {
    }

    public record EvaluationSnapshot(long testSetId, String testSetCode, int testSetVersion, Double mae, Double rmse,
            Double r2, Integer sampleCount, Instant finishedAt) {
    }

    public record ModelSummary(long id, String code, String algorithm, ModelVersion.Family family,
            ModelVersion.Status status, String statusReason, List<String> features, String dataVersion,
            String pipelineVersion, String trainedAt, Map<String, Object> hyperparameters, String fileName,
            String uploadedBy, Instant uploadedAt, boolean active, boolean activatable, EvaluationSnapshot evaluation) {

        public ModelSummary(long id, String code, String algorithm, ModelVersion.Family family,
                ModelVersion.Status status, String statusReason, List<String> features, String dataVersion,
                String pipelineVersion, String trainedAt, Map<String, Object> hyperparameters, String fileName,
                String uploadedBy, Instant uploadedAt, boolean active, EvaluationSnapshot evaluation) {
            this(id, code, algorithm, family, status, statusReason, features, dataVersion, pipelineVersion, trainedAt,
                    hyperparameters, fileName, uploadedBy, uploadedAt, active,
                    family == ModelVersion.Family.RANDOM_FOREST && status == ModelVersion.Status.EVALUATED, evaluation);
        }

        public ModelSummary(long id, String code, String algorithm, ModelVersion.Family family,
                ModelVersion.Status status, String statusReason, List<String> features, String dataVersion,
                String pipelineVersion, String trainedAt, Map<String, Object> hyperparameters, String uploadedBy,
                Instant uploadedAt, boolean active, EvaluationSnapshot evaluation) {
            this(id, code, algorithm, family, status, statusReason, features, dataVersion, pipelineVersion, trainedAt,
                    hyperparameters, null, uploadedBy, uploadedAt, active, evaluation);
        }
    }

    /** UC-11 version detail: metadata, features, validation metrics, evaluation history, file hash. */
    public record ModelDetail(ModelSummary summary, long packageSize, String tripsSha256, Integer trainingRows,
            Map<String, String> libraryVersions, Map<String, Object> validationMetrics, List<JobRow> evaluations) {
    }

    public record ActivationRow(long id, ModelActivation.Action action, String previousCode, String newCode,
            String performedBy, Instant performedAt, String reason) {

        public ActivationRow(long id, ModelActivation.Action action, String previousCode, String newCode,
                String performedBy, Instant performedAt) {
            this(id, action, previousCode, newCode, performedBy, performedAt, null);
        }
    }
}
