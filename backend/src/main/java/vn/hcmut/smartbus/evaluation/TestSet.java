package vn.hcmut.smartbus.evaluation;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/**
 * One version of an evaluation dataset (FR-14). Versions are immutable once stored; the CSV bytes are kept in
 * the same row (column {@code content}, accessed through {@link TestSetContentStore}).
 */
@Entity
@Table(name = "test_set")
public class TestSet {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String code;

    @Column(nullable = false)
    private int version;

    @Column(nullable = false)
    private String source;

    @Column(name = "file_name", nullable = false)
    private String fileName;

    @Column(name = "row_count", nullable = false)
    private int rowCount;

    @Column(name = "trip_count", nullable = false)
    private int tripCount;

    @Column(name = "route_count", nullable = false)
    private int routeCount;

    @Column(name = "time_from")
    private Instant timeFrom;

    @Column(name = "time_to")
    private Instant timeTo;

    @Column(name = "columns_csv", nullable = false)
    private String columnsCsv;

    @Column(name = "is_current", nullable = false)
    private boolean current;

    @Column(name = "created_by", nullable = false)
    private String createdBy;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    protected TestSet() {
    }

    public Long getId() {
        return id;
    }

    public String getCode() {
        return code;
    }

    public int getVersion() {
        return version;
    }

    public String getSource() {
        return source;
    }

    public String getFileName() {
        return fileName;
    }

    public int getRowCount() {
        return rowCount;
    }

    public int getTripCount() {
        return tripCount;
    }

    public int getRouteCount() {
        return routeCount;
    }

    public Instant getTimeFrom() {
        return timeFrom;
    }

    public Instant getTimeTo() {
        return timeTo;
    }

    public String getColumnsCsv() {
        return columnsCsv;
    }

    public boolean isCurrent() {
        return current;
    }

    public String getCreatedBy() {
        return createdBy;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public String label() {
        return code + " · v" + version;
    }
}
