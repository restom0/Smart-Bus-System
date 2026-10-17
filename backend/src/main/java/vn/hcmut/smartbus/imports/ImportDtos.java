package vn.hcmut.smartbus.imports;

import java.time.Instant;
import java.util.List;

public final class ImportDtos {

    private ImportDtos() {
    }

    public record RecordError(Integer lineNo, String field, String message) {
    }

    public record ImportRow(long id, ImportJob.Kind kind, String source, Instant startedAt, Instant finishedAt,
            int receivedCount, int errorCount, ImportJob.Status status, String testSetCode, Integer testSetVersion,
            String createdBy) {

        static ImportRow of(ImportJob job) {
            return new ImportRow(job.getId(), job.getKind(), job.getSource(), job.getStartedAt(), job.getFinishedAt(),
                    job.getReceivedCount(), job.getErrorCount(), job.getStatus(), job.getTestSetCode(),
                    job.getTestSetVersion(), job.getCreatedBy());
        }
    }

    /**
     * {@code errors}: page {@code page} (from 0) of the stored errors, {@code pageSize} per page;
     * {@code storedErrors} is lower than the error count only for imports recorded before every error was kept.
     */
    public record ImportDetail(ImportRow job, List<RecordError> errors, int page, int pageSize, long storedErrors) {
    }
}
