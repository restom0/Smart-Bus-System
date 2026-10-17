package vn.hcmut.smartbus.model;

import java.time.Instant;
import java.util.List;

public final class ModelDtos {

    private ModelDtos() {
    }

    public record Check(String label, boolean passed, String detail) {
    }

    /** Result of an upload: all FR-11 checks, and the stored model when every check passed. */
    public record ImportResult(String fileName, long sizeBytes, boolean accepted, List<Check> checks,
            ModelSummary model, String evaluationNote) {
    }

    public record EvaluationSnapshot(long testSetId, String testSetCode, int testSetVersion, Double mae, Double rmse,
            Double r2, Integer sampleCount, Instant finishedAt) {
    }

    public record ModelSummary(long id, String code, String algorithm, ModelVersion.Family family,
            ModelVersion.Status status, String statusReason, List<String> features, String dataVersion,
            String pipelineVersion, String uploadedBy, Instant uploadedAt, boolean active,
            EvaluationSnapshot evaluation) {
    }

    public record ActivationRow(long id, ModelActivation.Action action, String previousCode, String newCode,
            String performedBy, Instant performedAt) {
    }
}
