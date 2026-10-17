package vn.hcmut.smartbus.evaluation;

import java.time.Clock;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import vn.hcmut.smartbus.common.ApiException;
import vn.hcmut.smartbus.common.CsvTable;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.Comparison;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.ComparisonRow;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.JobRow;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.TestSetSummary;
import vn.hcmut.smartbus.model.ModelAlgorithm;
import vn.hcmut.smartbus.model.ModelArtifactStore;
import vn.hcmut.smartbus.model.ModelVersion;
import vn.hcmut.smartbus.model.ModelVersionRepository;
import vn.hcmut.smartbus.prediction.FeatureCatalog;
import vn.hcmut.smartbus.prediction.OnnxModel;

/**
 * FR-12 / UC-08: evaluation runs automatically — after every valid upload on the current test set, and on
 * every stored model when the Admin sets a new current test set. Nobody picks data or presses "run".
 */
@Service
public class EvaluationService {

    public static final String NO_TEST_SET_REASON =
            "Chưa có bộ test hợp lệ. Hệ thống sẽ tự đánh giá khi Admin thiết lập bộ test hiện hành.";
    static final String NO_TRAINING_TRIPS_REASON =
            "Gói thiếu danh sách chuyến train/validation, không xác minh được bộ test tách biệt";
    static final int MIN_BASELINES = 3;
    private static final int BATCH = 2048;
    private static final Logger log = LoggerFactory.getLogger(EvaluationService.class);

    private final JdbcTemplate jdbc;
    private final EvaluationJobRepository jobs;
    private final TestSetRepository testSets;
    private final TestSetContentStore contents;
    private final ModelVersionRepository models;
    private final ModelArtifactStore artifacts;
    private final Clock clock;

    public EvaluationService(JdbcTemplate jdbc, EvaluationJobRepository jobs, TestSetRepository testSets,
            TestSetContentStore contents, ModelVersionRepository models, ModelArtifactStore artifacts, Clock clock) {
        this.jdbc = jdbc;
        this.jobs = jobs;
        this.testSets = testSets;
        this.contents = contents;
        this.models = models;
        this.artifacts = artifacts;
        this.clock = clock;
    }

    /** UC-07 step 5 / AC-25. Returns the note shown to the Data Scientist after the upload. */
    @Transactional
    public String enqueueForModel(ModelVersion model) {
        Optional<TestSet> current = testSets.findByCurrentTrue();
        if (current.isEmpty()) {
            model.markWaiting(NO_TEST_SET_REASON);
            return NO_TEST_SET_REASON;
        }
        insertJob(model.getId(), current.get().getId(), EvaluationJob.Trigger.MODEL_UPLOADED);
        model.markWaiting(null);
        return "Đã tự động tạo tác vụ đánh giá trên bộ test hiện hành " + current.get().label() + ".";
    }

    /** UC-11 step 4 / AC-26: every stored package is evaluated on the new current version. */
    @Transactional
    public int enqueueForTestSet(long testSetId) {
        int queued = 0;
        for (ModelVersion model : models.findAll()) {
            queued += insertJob(model.getId(), testSetId, EvaluationJob.Trigger.TEST_SET_CURRENT);
        }
        return queued;
    }

    private int insertJob(long modelId, long testSetId, EvaluationJob.Trigger trigger) {
        return jdbc.update("""
                insert into evaluation_job (model_version_id, test_set_id, status, trigger_reason)
                values (?, ?, 'QUEUED', ?) on conflict (model_version_id, test_set_id) do nothing""",
                modelId, testSetId, trigger.name());
    }

    /** Claims the oldest queued job; safe with several backend instances. */
    @Transactional
    public Optional<Long> claimNext() {
        List<Long> ids = jdbc.queryForList("""
                update evaluation_job set status = 'RUNNING', started_at = now()
                where id = (select id from evaluation_job where status = 'QUEUED'
                            order by created_at, id limit 1 for update skip locked)
                returning id""", Long.class);
        return ids.stream().findFirst();
    }

    @Transactional
    public void requeueInterrupted() {
        jdbc.update("update evaluation_job set status = 'QUEUED', started_at = null where status = 'RUNNING'");
    }

    @Transactional
    public void run(long jobId) {
        EvaluationJob job = jobs.findById(jobId).orElseThrow();
        ModelVersion model = models.findById(job.getModelVersionId()).orElseThrow();
        TestSet testSet = testSets.findById(job.getTestSetId()).orElseThrow();
        List<String> features = model.features();
        try {
            CsvTable table = CsvTable.parse(contents.content(testSet.getId()));
            List<String> missing = new ArrayList<>(features.stream().filter(f -> !table.has(f)).toList());
            if (!table.has(FeatureCatalog.LABEL)) {
                missing.add(FeatureCatalog.LABEL);
            }
            if (!missing.isEmpty()) {
                fail(job, model, "Bộ test thiếu cột " + String.join(", ", missing) + " mà mô hình cần", null, null);
                return;
            }
            // Packages stored before trips.txt became mandatory: without the trips, no overlap is not proof of separation.
            if (artifacts.countTrainingTrips(model.getId()) == 0) {
                fail(job, model, NO_TRAINING_TRIPS_REASON, null, null);
                return;
            }
            int overlap = artifacts.countTrainingOverlap(model.getId(), testSet.getId());
            if (overlap > 0) {
                fail(job, model, "Bộ test trùng " + overlap + " chuyến với dữ liệu train/validation của mô hình",
                        null, null);
                return;
            }
            int n = table.size();
            double[] actual = new double[n];
            double[] predicted = new double[n];
            int failed = 0;
            try (OnnxModel onnx = OnnxModel.load(artifacts.load(model.getId()), features)) {
                for (int start = 0; start < n; start += BATCH) {
                    int end = Math.min(n, start + BATCH);
                    float[][] rows = new float[end - start][features.size()];
                    for (int r = start; r < end; r++) {
                        for (int f = 0; f < features.size(); f++) {
                            rows[r - start][f] = Float.parseFloat(table.value(r, features.get(f)));
                        }
                        actual[r] = Double.parseDouble(table.value(r, FeatureCatalog.LABEL));
                    }
                    float[] out = onnx.predict(rows);
                    for (int r = start; r < end; r++) {
                        predicted[r] = out[r - start];
                        if (!Double.isFinite(predicted[r])) {
                            failed++;
                        }
                    }
                }
            }
            if (failed > 0) {
                fail(job, model, failed + " mẫu trả giá trị không hữu hạn; kết quả không được xếp hạng", n, failed);
                return;
            }
            job.succeed(n, RegressionMetrics.of(actual, predicted), clock.instant());
            model.markEvaluated();
        } catch (Exception ex) {
            log.warn("Evaluation job {} failed", jobId, ex);
            fail(job, model, "Lỗi khi chạy mô hình: " + ex.getMessage(), null, null);
        }
    }

    private void fail(EvaluationJob job, ModelVersion model, String message, Integer samples, Integer failed) {
        job.fail(message, samples, failed, clock.instant());
        model.markEvaluationFailed(message);
    }

    @Transactional(readOnly = true)
    public List<JobRow> jobs(int limit) {
        return toRows(jobs.findAllByOrderByCreatedAtDesc(PageRequest.of(0, Math.min(limit, 200))));
    }

    @Transactional(readOnly = true)
    public List<JobRow> jobsForTestSet(long testSetId) {
        return toRows(jobs.findByTestSetIdOrderByCreatedAtDesc(testSetId));
    }

    @Transactional(readOnly = true)
    public List<JobRow> jobsForModel(long modelId) {
        return toRows(jobs.findByModelVersionIdOrderByCreatedAtDesc(modelId));
    }

    /** Defaults to the current test set; results of different versions are never mixed. */
    @Transactional(readOnly = true)
    public Comparison comparison(Long testSetId) {
        TestSet testSet = testSetId == null
                ? testSets.findByCurrentTrue().orElseThrow(() -> ApiException.notFound("Chưa có bộ test hiện hành"))
                : testSets.findById(testSetId).orElseThrow(() -> ApiException.notFound("Không tìm thấy bộ test"));
        List<EvaluationJob> succeeded = jobs.findByTestSetIdOrderByCreatedAtDesc(testSet.getId()).stream()
                .filter(job -> job.getStatus() == EvaluationJob.Status.SUCCEEDED).toList();
        Map<Long, ModelVersion> byId = models.findAllById(succeeded.stream().map(EvaluationJob::getModelVersionId)
                .toList()).stream().collect(Collectors.toMap(ModelVersion::getId, Function.identity()));
        double bestMae = succeeded.stream().mapToDouble(EvaluationJob::getMae).min().orElse(Double.NaN);
        List<ComparisonRow> rows = succeeded.stream()
                .filter(job -> byId.containsKey(job.getModelVersionId()))
                .map(job -> {
                    ModelVersion model = byId.get(job.getModelVersionId());
                    return new ComparisonRow(model.getId(), model.getCode(), model.getAlgorithm(), model.getFamily(),
                            job.getMae(), job.getRmse(), job.getR2(), job.getSampleCount(), job.getMae() == bestMae,
                            job.getFinishedAt());
                })
                .sorted(Comparator.comparing((ComparisonRow row) -> row.family() != ModelVersion.Family.RANDOM_FOREST)
                        .thenComparingDouble(ComparisonRow::mae))
                .toList();
        int baselines = baselineMethods(rows);
        boolean hasForest = rows.stream().anyMatch(row -> row.family() == ModelVersion.Family.RANDOM_FOREST);
        boolean complete = hasForest && baselines >= MIN_BASELINES;
        String note = complete ? null
                : !hasForest ? "Chưa có kết quả Random Forest trên phiên bản này"
                : "Chưa đủ baseline: cần " + MIN_BASELINES + " thuật toán khác nhau, hiện có " + baselines;
        return new Comparison(TestSetSummary.of(testSet, jobs.countByTestSetId(testSet.getId())), rows, baselines,
                complete, note);
    }

    /**
     * Distinct baseline algorithms among the rows: several versions of one algorithm stay visible in the table but
     * count as one method compared with the Random Forest.
     */
    static int baselineMethods(List<ComparisonRow> rows) {
        return (int) rows.stream()
                .filter(row -> row.family() == ModelVersion.Family.BASELINE)
                .map(row -> ModelAlgorithm.of(row.algorithm()).map(Enum::name).orElse(ModelAlgorithm.key(row.algorithm())))
                .distinct()
                .count();
    }

    private List<JobRow> toRows(List<EvaluationJob> list) {
        Set<Long> modelIds = new HashSet<>();
        Set<Long> testSetIds = new HashSet<>();
        list.forEach(job -> {
            modelIds.add(job.getModelVersionId());
            testSetIds.add(job.getTestSetId());
        });
        Map<Long, ModelVersion> modelById = models.findAllById(modelIds).stream()
                .collect(Collectors.toMap(ModelVersion::getId, Function.identity()));
        Map<Long, TestSet> setById = testSets.findAllById(testSetIds).stream()
                .collect(Collectors.toMap(TestSet::getId, Function.identity()));
        return list.stream()
                .filter(job -> modelById.containsKey(job.getModelVersionId()) && setById.containsKey(job.getTestSetId()))
                .map(job -> {
                    ModelVersion model = modelById.get(job.getModelVersionId());
                    TestSet set = setById.get(job.getTestSetId());
                    return new JobRow(job.getId(), model.getId(), model.getCode(), model.getAlgorithm(),
                            model.getFamily(), set.getId(), set.getCode(), set.getVersion(), set.label(),
                            job.getStatus(), job.getTrigger(), job.getSampleCount(), job.getFailedSampleCount(),
                            job.getMae(), job.getRmse(), job.getR2(), job.getMessage(), job.getCreatedAt(),
                            job.getFinishedAt());
                })
                .toList();
    }
}
