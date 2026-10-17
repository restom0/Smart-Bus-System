package vn.hcmut.smartbus.evaluation;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import vn.hcmut.smartbus.imports.ImportDtos.RecordError;
import vn.hcmut.smartbus.model.ModelVersion;

public final class EvaluationDtos {

    private EvaluationDtos() {
    }

    public record TestSetSummary(long id, String code, int version, String label, String source, String fileName,
            int rowCount, int tripCount, int routeCount, Instant timeFrom, Instant timeTo, boolean current,
            long evaluationCount, String createdBy, Instant createdAt) {

        static TestSetSummary of(TestSet set, long evaluations) {
            return new TestSetSummary(set.getId(), set.getCode(), set.getVersion(), set.label(), set.getSource(),
                    set.getFileName(), set.getRowCount(), set.getTripCount(), set.getRouteCount(), set.getTimeFrom(),
                    set.getTimeTo(), set.isCurrent(), evaluations, set.getCreatedBy(), set.getCreatedAt());
        }
    }

    /** UC-11 detail: stats, the first rows and the evaluations that ran on this version. */
    public record TestSetDetail(TestSetSummary summary, List<String> columns, List<Map<String, String>> preview,
            List<JobRow> evaluations) {
    }

    /** Upload result: the stored version, or the import record listing every rejected row. */
    public record TestSetImportOutcome(boolean accepted, long importJobId, TestSetSummary testSet, int errorCount,
            List<RecordError> errors) {
    }

    public record JobRow(long id, long modelId, String modelCode, String algorithm, ModelVersion.Family family,
            long testSetId, String testSetCode, int testSetVersion, String testSetLabel, EvaluationJob.Status status,
            EvaluationJob.Trigger trigger,
            Integer sampleCount, Integer failedSampleCount, Double mae, Double rmse, Double r2, String message,
            Instant createdAt, Instant finishedAt) {
    }

    public record ComparisonRow(long modelId, String modelCode, String algorithm, ModelVersion.Family family,
            double mae, double rmse, double r2, int sampleCount, boolean bestMae, Instant finishedAt) {
    }

    /** FR-12 comparison on one test set version; {@code note} is "Chưa đủ baseline" until RF + 3 baselines exist. */
    public record Comparison(TestSetSummary testSet, List<ComparisonRow> rows, int baselineCount,
            boolean complete, String note) {
    }
}
