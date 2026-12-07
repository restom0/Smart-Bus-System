package vn.hcmut.smartbus.evaluation;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.time.Clock;
import java.time.Instant;
import java.util.regex.Pattern;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import vn.hcmut.smartbus.common.ApiException;
import vn.hcmut.smartbus.common.CsvTable;
import vn.hcmut.smartbus.common.TextLimits;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.TestSetDetail;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.TestSetImportOutcome;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.TestSetSummary;
import vn.hcmut.smartbus.imports.ImportDtos.RecordError;
import vn.hcmut.smartbus.imports.ImportJob;
import vn.hcmut.smartbus.imports.ImportService;
import vn.hcmut.smartbus.model.ModelArtifactStore;

/** UC-11 Quản lý dữ liệu đánh giá (Admin): import, check and version test sets; set the current one. */
@Service
public class TestSetService {

    private static final Pattern CODE = Pattern.compile("[a-z0-9][a-z0-9-]{1,62}");
    private static final int MAX_SOURCE = 255; // test_set.source
    private static final int PREVIEW_ROWS = 5;

    private final TestSetRepository testSets;
    private final TestSetContentStore contents;
    private final EvaluationJobRepository jobs;
    private final EvaluationService evaluations;
    private final ImportService imports;
    private final ModelArtifactStore artifacts;
    private final Clock clock;

    public TestSetService(TestSetRepository testSets, TestSetContentStore contents, EvaluationJobRepository jobs,
            EvaluationService evaluations, ImportService imports, ModelArtifactStore artifacts, Clock clock) {
        this.testSets = testSets;
        this.contents = contents;
        this.jobs = jobs;
        this.evaluations = evaluations;
        this.imports = imports;
        this.artifacts = artifacts;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<TestSetSummary> list() {
        List<TestSet> sets = testSets.findAllByOrderByCreatedAtDesc();
        if (sets.isEmpty()) {
            return List.of();
        }
        Map<Long, Long> counts = new LinkedHashMap<>();
        for (EvaluationJobRepository.TestSetJobCount row : jobs.countByTestSetIds(sets.stream().map(TestSet::getId).toList())) {
            counts.put(row.getTestSetId(), row.getCount());
        }
        return sets.stream()
                .map(set -> TestSetSummary.of(set, counts.getOrDefault(set.getId(), 0L)))
                .toList();
    }

    @Transactional(readOnly = true)
    public TestSetSummary current() {
        return testSets.findByCurrentTrue().map(set -> TestSetSummary.of(set, jobs.countByTestSetId(set.getId())))
                .orElse(null);
    }

    @Transactional(readOnly = true)
    public TestSetDetail detail(long testSetId) {
        TestSet set = testSets.findById(testSetId).orElseThrow(() -> ApiException.notFound("Không tìm thấy bộ test"));
        List<Map<String, String>> preview = new ArrayList<>();
        List<String> columns = List.of(set.getColumnsCsv().split(","));
        try {
            CsvTable table = CsvTable.parsePreview(contents.content(testSetId), PREVIEW_ROWS);
            for (int row = 0; row < Math.min(PREVIEW_ROWS, table.size()); row++) {
                Map<String, String> values = new LinkedHashMap<>();
                for (String column : table.header()) {
                    values.put(column, table.value(row, column));
                }
                preview.add(values);
            }
        } catch (java.io.IOException ex) {
            throw new IllegalStateException("Stored test set is unreadable", ex);
        }
        return new TestSetDetail(TestSetSummary.of(set, jobs.countByTestSetId(testSetId)), columns, preview,
                evaluations.jobsForTestSet(testSetId));
    }

    /**
     * FR-14 / UC-11 steps 1–2. Rejected files keep the current test set unchanged and are recorded in the
     * import history with every error (AC-23).
     */
    @Transactional
    public TestSetImportOutcome importTestSet(String code, Integer version, String source, String fileName,
            byte[] content, String user) {
        Instant started = clock.instant();
        List<RecordError> errors = new ArrayList<>();
        String cleanCode = code == null ? "" : code.trim().toLowerCase();
        if (!CODE.matcher(cleanCode).matches()) {
            errors.add(new RecordError(null, "code", "Mã bộ test chỉ gồm chữ thường, số và dấu gạch ngang"));
        }
        if (version == null || version < 1) {
            errors.add(new RecordError(null, "version", "Phiên bản phải là số nguyên từ 1"));
        } else if (testSets.existsByCodeAndVersion(cleanCode, version)) {
            errors.add(new RecordError(null, "version",
                    "Phiên bản đã tồn tại; thay đổi dữ liệu phải nhập phiên bản mới"));
        }
        if (source == null || source.isBlank()) {
            errors.add(new RecordError(null, "source", "Nhập nguồn dữ liệu"));
        } else if (TextLimits.length(source.trim()) > MAX_SOURCE) {
            errors.add(new RecordError(null, "source", "Nguồn dữ liệu tối đa " + MAX_SOURCE + " ký tự"));
        }
        TestSetParser.Parsed parsed = TestSetParser.parse(content);
        errors.addAll(parsed.errors());
        if (parsed.valid() && !parsed.tripIds().isEmpty()) {
            List<String> overlap = artifacts.trainingTripsAmong(parsed.tripIds());
            if (!overlap.isEmpty()) {
                errors.add(new RecordError(null, "trip_id", "Trùng chuyến với dữ liệu train/validation: "
                        + String.join(", ", overlap)));
            }
        }
        int received = parsed.table() == null ? 0 : parsed.table().size();
        if (!errors.isEmpty()) {
            ImportJob job = imports.record(ImportJob.Kind.EVALUATION_DATA, fileName, user, started, ImportJob.Status.FAILED,
                    received, errors, cleanCode, version);
            return new TestSetImportOutcome(false, job.getId(), null, errors.size(),
                    errors.stream().limit(50).toList());
        }
        long id = contents.insert(new TestSetContentStore.NewTestSet(cleanCode, version, source.trim(),
                TextLimits.fileName(fileName),
                received, parsed.tripIds().size(), parsed.routeCount(), parsed.timeFrom(), parsed.timeTo(),
                String.join(",", parsed.table().header()), user, content, parsed.tripIds()));
        ImportJob job = imports.record(ImportJob.Kind.EVALUATION_DATA, fileName, user, started, ImportJob.Status.SUCCEEDED,
                received, List.of(), cleanCode, version);
        TestSet saved = testSets.findById(id).orElseThrow();
        return new TestSetImportOutcome(true, job.getId(), TestSetSummary.of(saved, 0), 0, List.of());
    }

    /** UC-11 steps 3–4: exactly one current version; every stored model is evaluated on it automatically. */
    @Transactional
    public TestSetSummary makeCurrent(long testSetId) {
        if (!testSets.existsById(testSetId)) {
            throw ApiException.notFound("Không tìm thấy bộ test");
        }
        contents.makeCurrent(testSetId);
        evaluations.enqueueForTestSet(testSetId);
        TestSet set = testSets.findById(testSetId).orElseThrow();
        return TestSetSummary.of(set, jobs.countByTestSetId(testSetId));
    }
}
