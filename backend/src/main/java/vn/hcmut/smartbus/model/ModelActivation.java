package vn.hcmut.smartbus.model;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** FR-09 audit row: who switched the serving model, when, from which version to which. */
@Entity
@Table(name = "model_activation")
public class ModelActivation {

    public enum Action {
        ACTIVATE,
        ROLLBACK
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "previous_model_id")
    private Long previousModelId;

    @Column(name = "new_model_id", nullable = false)
    private Long newModelId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private Action action;

    @Column(name = "performed_by", nullable = false)
    private String performedBy;

    @Column(name = "performed_at", nullable = false)
    private Instant performedAt;

    @Column(name = "reason")
    private String reason;

    protected ModelActivation() {
    }

    public ModelActivation(Long previousModelId, Long newModelId, Action action, String performedBy, Instant at) {
        this(previousModelId, newModelId, action, performedBy, at, null);
    }

    public ModelActivation(Long previousModelId, Long newModelId, Action action, String performedBy, Instant at,
            String reason) {
        this.previousModelId = previousModelId;
        this.newModelId = newModelId;
        this.action = action;
        this.performedBy = performedBy;
        this.performedAt = at;
        this.reason = reason == null || reason.isBlank() ? null
                : reason.trim().length() > 500 ? reason.trim().substring(0, 500) : reason.trim();
    }

    public Long getId() {
        return id;
    }

    public Long getPreviousModelId() {
        return previousModelId;
    }

    public Long getNewModelId() {
        return newModelId;
    }

    public Action getAction() {
        return action;
    }

    public String getPerformedBy() {
        return performedBy;
    }

    public Instant getPerformedAt() {
        return performedAt;
    }

    public String getReason() {
        return reason;
    }
}
