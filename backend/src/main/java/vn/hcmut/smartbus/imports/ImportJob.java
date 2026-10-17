package vn.hcmut.smartbus.imports;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** FR-08: one data import (operational data or evaluation data) with its counts and outcome. */
@Entity
@Table(name = "import_job")
public class ImportJob {

    public enum Kind {
        LEGACY_SEED,
        STATIONS_CSV,
        EVALUATION_DATA
    }

    public enum Status {
        RUNNING,
        SUCCEEDED,
        FAILED
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Kind kind;

    @Column(nullable = false)
    private String source;

    @Column(name = "started_at", nullable = false)
    private Instant startedAt;

    @Column(name = "finished_at")
    private Instant finishedAt;

    @Column(name = "received_count", nullable = false)
    private int receivedCount;

    @Column(name = "error_count", nullable = false)
    private int errorCount;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Status status = Status.RUNNING;

    @Column(name = "test_set_code")
    private String testSetCode;

    @Column(name = "test_set_version")
    private Integer testSetVersion;

    @Column(name = "created_by", nullable = false)
    private String createdBy;

    protected ImportJob() {
    }

    public ImportJob(Kind kind, String source, String createdBy, Instant startedAt) {
        this.kind = kind;
        this.source = source;
        this.createdBy = createdBy;
        this.startedAt = startedAt;
    }

    public void linkTestSet(String code, Integer version) {
        this.testSetCode = code;
        this.testSetVersion = version;
    }

    public void finish(Status status, int received, int errors, Instant at) {
        this.status = status;
        this.receivedCount = received;
        this.errorCount = errors;
        this.finishedAt = at;
    }

    public Long getId() {
        return id;
    }

    public Kind getKind() {
        return kind;
    }

    public String getSource() {
        return source;
    }

    public Instant getStartedAt() {
        return startedAt;
    }

    public Instant getFinishedAt() {
        return finishedAt;
    }

    public int getReceivedCount() {
        return receivedCount;
    }

    public int getErrorCount() {
        return errorCount;
    }

    public Status getStatus() {
        return status;
    }

    public String getTestSetCode() {
        return testSetCode;
    }

    public Integer getTestSetVersion() {
        return testSetVersion;
    }

    public String getCreatedBy() {
        return createdBy;
    }
}
