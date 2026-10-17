package vn.hcmut.smartbus.imports;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** One rejected record of an import with its reason (AC-13). */
@Entity
@Table(name = "import_error")
public class ImportError {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "import_job_id", nullable = false)
    private Long importJobId;

    @Column(name = "line_no")
    private Integer lineNo;

    private String field;

    @Column(nullable = false)
    private String message;

    protected ImportError() {
    }

    public ImportError(Long importJobId, Integer lineNo, String field, String message) {
        this.importJobId = importJobId;
        this.lineNo = lineNo;
        this.field = field;
        this.message = message.length() > 500 ? message.substring(0, 500) : message;
    }

    public Integer getLineNo() {
        return lineNo;
    }

    public String getField() {
        return field;
    }

    public String getMessage() {
        return message;
    }
}
