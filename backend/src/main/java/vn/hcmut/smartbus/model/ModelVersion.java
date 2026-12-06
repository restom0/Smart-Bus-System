package vn.hcmut.smartbus.model;

import java.time.Instant;
import java.util.Arrays;
import java.util.List;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import vn.hcmut.smartbus.common.TextLimits;

/** An uploaded model package (FR-11). The ONNX bytes live in model_artifact. */
@Entity
@Table(name = "model_version")
public class ModelVersion {

    /** status_reason is varchar(500); a failure message from ONNX Runtime can be longer. */
    private static final int MAX_REASON = 500;

    public enum Family {
        RANDOM_FOREST,
        BASELINE
    }

    /** "Chờ đánh giá", "Đã đánh giá", or evaluation failed without ever succeeding. */
    public enum Status {
        PENDING_EVALUATION,
        EVALUATED,
        EVALUATION_FAILED
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private String code;

    @Column(nullable = false)
    private String algorithm;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Family family;

    @Column(nullable = false)
    private String task;

    @Column(name = "features_csv", nullable = false)
    private String featuresCsv;

    @Column(name = "output_unit", nullable = false)
    private String outputUnit;

    @Column(name = "data_version", nullable = false)
    private String dataVersion;

    @Column(name = "pipeline_version", nullable = false)
    private String pipelineVersion;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Status status = Status.PENDING_EVALUATION;

    @Column(name = "status_reason")
    private String statusReason;

    @Column(name = "package_file_name", nullable = false)
    private String packageFileName;

    @Column(name = "package_size", nullable = false)
    private long packageSize;

    @Column(name = "metadata_json", nullable = false)
    private String metadataJson;

    @Column(name = "uploaded_by", nullable = false)
    private String uploadedBy;

    @Column(name = "uploaded_at", nullable = false)
    private Instant uploadedAt = Instant.now();

    protected ModelVersion() {
    }

    public ModelVersion(ModelMetadata metadata, Family family, String metadataJson, String packageFileName,
            long packageSize, String uploadedBy) {
        this.code = metadata.version().trim();
        this.algorithm = metadata.algorithm().trim();
        this.family = family;
        this.task = metadata.task().trim();
        this.featuresCsv = String.join(",", metadata.features());
        this.outputUnit = metadata.outputUnit().trim();
        this.dataVersion = metadata.dataVersion().trim();
        this.pipelineVersion = metadata.pipelineVersion().trim();
        this.metadataJson = metadataJson;
        this.packageFileName = packageFileName;
        this.packageSize = packageSize;
        this.uploadedBy = uploadedBy;
    }

    public void markEvaluated() {
        this.status = Status.EVALUATED;
        this.statusReason = null;
    }

    /** A failed run never revokes an earlier success; it only records why this package is not evaluated. */
    public void markEvaluationFailed(String reason) {
        if (status != Status.EVALUATED) {
            this.status = Status.EVALUATION_FAILED;
            this.statusReason = TextLimits.clip(reason, MAX_REASON);
        }
    }

    public void markWaiting(String reason) {
        if (status != Status.EVALUATED) {
            this.status = Status.PENDING_EVALUATION;
            this.statusReason = TextLimits.clip(reason, MAX_REASON);
        }
    }

    public List<String> features() {
        return Arrays.asList(featuresCsv.split(","));
    }

    public Long getId() {
        return id;
    }

    public String getCode() {
        return code;
    }

    public String getAlgorithm() {
        return algorithm;
    }

    public Family getFamily() {
        return family;
    }

    public String getTask() {
        return task;
    }

    public String getOutputUnit() {
        return outputUnit;
    }

    public String getDataVersion() {
        return dataVersion;
    }

    public String getPipelineVersion() {
        return pipelineVersion;
    }

    public Status getStatus() {
        return status;
    }

    public String getStatusReason() {
        return statusReason;
    }

    public String getPackageFileName() {
        return packageFileName;
    }

    public long getPackageSize() {
        return packageSize;
    }

    public String getMetadataJson() {
        return metadataJson;
    }

    public String getUploadedBy() {
        return uploadedBy;
    }

    public Instant getUploadedAt() {
        return uploadedAt;
    }
}
