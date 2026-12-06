package vn.hcmut.smartbus.evaluation;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** One automatic evaluation of a model on one test set version (FR-12). Nobody starts these by hand. */
@Entity
@Table(name = "evaluation_job")
public class EvaluationJob {

    public enum Status {
        QUEUED,
        RUNNING,
        SUCCEEDED,
        FAILED
    }

    public enum Trigger {
        MODEL_UPLOADED,
        TEST_SET_CURRENT
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "model_version_id", nullable = false)
    private Long modelVersionId;

    @Column(name = "test_set_id", nullable = false)
    private Long testSetId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Status status = Status.QUEUED;

    @Enumerated(EnumType.STRING)
    @Column(name = "trigger_reason", nullable = false)
    private Trigger trigger;

    @Column(name = "sample_count")
    private Integer sampleCount;

    @Column(name = "failed_sample_count")
    private Integer failedSampleCount;

    private Double mae;

    private Double rmse;

    private Double r2;

    private String message;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    @Column(name = "started_at")
    private Instant startedAt;

    @Column(name = "finished_at")
    private Instant finishedAt;

    @Column(name = "locked_until")
    private Instant lockedUntil;

    @Column(name = "breakdown_json")
    private String breakdownJson;

    @Column(name = "processed_count")
    private Integer processedCount;

    @Column(name = "total_count")
    private Integer totalCount;

    protected EvaluationJob() {
    }

    public void succeed(int samples, RegressionMetrics metrics, String breakdownJson, Instant at) {
        this.status = Status.SUCCEEDED;
        this.sampleCount = samples;
        this.processedCount = samples;
        this.totalCount = samples;
        this.failedSampleCount = 0;
        this.mae = metrics.mae();
        this.rmse = metrics.rmse();
        this.r2 = metrics.r2();
        this.breakdownJson = breakdownJson;
        this.message = null;
        this.lockedUntil = null;
        this.finishedAt = at;
    }

    public void fail(String message, Integer samples, Integer failedSamples, Instant at) {
        this.status = Status.FAILED;
        this.sampleCount = samples;
        this.failedSampleCount = failedSamples;
        this.message = message.length() > 1000 ? message.substring(0, 1000) : message;
        this.lockedUntil = null;
        this.finishedAt = at;
    }

    public Long getId() {
        return id;
    }

    public Long getModelVersionId() {
        return modelVersionId;
    }

    public Long getTestSetId() {
        return testSetId;
    }

    public Status getStatus() {
        return status;
    }

    public Trigger getTrigger() {
        return trigger;
    }

    public Integer getSampleCount() {
        return sampleCount;
    }

    public Integer getFailedSampleCount() {
        return failedSampleCount;
    }

    public Double getMae() {
        return mae;
    }

    public Double getRmse() {
        return rmse;
    }

    public Double getR2() {
        return r2;
    }

    public String getMessage() {
        return message;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getStartedAt() {
        return startedAt;
    }

    public Instant getFinishedAt() {
        return finishedAt;
    }

    public String getBreakdownJson() {
        return breakdownJson;
    }

    public Integer getProcessedCount() {
        return processedCount;
    }

    public Integer getTotalCount() {
        return totalCount;
    }
}
