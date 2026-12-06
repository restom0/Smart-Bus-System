package vn.hcmut.smartbus.evaluation;

import java.time.Clock;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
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
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import tools.jackson.databind.ObjectMapper;

import vn.hcmut.smartbus.common.ApiException;
import vn.hcmut.smartbus.common.CsvTable;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.BreakdownBucket;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.Comparison;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.ComparisonRow;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.EvaluationBreakdown;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.JobRow;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.TestSetSummary;
import vn.hcmut.smartbus.model.ModelAlgorithm;
import vn.hcmut.smartbus.model.ModelArtifactStore;
import vn.hcmut.smartbus.model.ModelVersion;
import vn.hcmut.smartbus.model.ModelVersionRepository;
import vn.hcmut.smartbus.prediction.FeatureCatalog;
import vn.hcmut.smartbus.prediction.OnnxModel;
import vn.hcmut.smartbus.transit.Route;
import vn.hcmut.smartbus.transit.RouteRepository;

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
    private final RouteRepository routes;
    private final ObjectMapper objectMapper;
    private final TransactionTemplate tx;
    private final Clock clock;

    public EvaluationService(JdbcTemplate jdbc, EvaluationJobRepository jobs, TestSetRepository testSets,
            TestSetContentStore contents, ModelVersionRepository models, ModelArtifactStore artifacts,
            RouteRepository routes, ObjectMapper objectMapper, PlatformTransactionManager transactionManager,
            Clock clock) {
        this.jdbc = jdbc;
        this.jobs = jobs;
        this.testSets = testSets;
        this.contents = contents;
        this.models = models;
        this.artifacts = artifacts;
        this.routes = routes;
        this.objectMapper = objectMapper;
        this.tx = new TransactionTemplate(transactionManager);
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

    /**
     * Claims the oldest queued job or a job whose worker lease expired; safe with several backend instances and
     * recovers crashed workers without resetting jobs actively executing on peer replicas.
     */
    @Transactional
    public Optional<Long> claimNext() {
        List<Long> ids = jdbc.queryForList("""
                update evaluation_job
                set status = 'RUNNING',
                    started_at = coalesce(started_at, now()),
                    locked_until = now() + interval '10 minutes'
                where id = (
                    select id from evaluation_job
                    where status = 'QUEUED' or (status = 'RUNNING' and locked_until is not null and locked_until < now())
                    order by created_at, id limit 1 for update skip locked
                )
                returning id""", Long.class);
        return ids.stream().findFirst();
    }

    @Transactional
    public void requeueInterrupted() {
        jdbc.update("""
                update evaluation_job
                set status = 'QUEUED', started_at = null, locked_until = null
                where status = 'RUNNING' and (locked_until is null or locked_until < now())""");
    }

    private record JobInputs(long modelId, long testSetId, List<String> features, int trainingTrips, int overlap,
            byte[] csvBytes, byte[] onnxBytes) {
    }

    /** Executes CSV parsing and ONNX batch inference outside a database transaction so Hikari connections stay free. */
    public void run(long jobId) {
        JobInputs inputs = tx.execute(status -> {
            EvaluationJob job = jobs.findById(jobId).orElseThrow();
            ModelVersion model = models.findById(job.getModelVersionId()).orElseThrow();
            long testSetId = job.getTestSetId();
            int trainingTrips = artifacts.countTrainingTrips(model.getId());
            int overlap = trainingTrips > 0 ? artifacts.countTrainingOverlap(model.getId(), testSetId) : 0;
            byte[] csv = trainingTrips > 0 && overlap == 0 ? contents.content(testSetId) : null;
            byte[] onnx = trainingTrips > 0 && overlap == 0 ? artifacts.load(model.getId()) : null;
            return new JobInputs(model.getId(), testSetId, model.features(), trainingTrips, overlap, csv, onnx);
        });
        if (inputs == null) {
            return;
        }
        try {
            if (inputs.trainingTrips() == 0) {
                recordFailure(jobId, NO_TRAINING_TRIPS_REASON, null, null);
                return;
            }
            if (inputs.overlap() > 0) {
                recordFailure(jobId, "Bộ test trùng " + inputs.overlap()
                        + " chuyến với dữ liệu train/validation của mô hình", null, null);
                return;
            }
            CsvTable table = CsvTable.parse(inputs.csvBytes());
            List<String> features = inputs.features();
            List<String> missing = new ArrayList<>(features.stream().filter(f -> !table.has(f)).toList());
            if (!table.has(FeatureCatalog.LABEL)) {
                missing.add(FeatureCatalog.LABEL);
            }
            if (!missing.isEmpty()) {
                recordFailure(jobId, "Bộ test thiếu cột " + String.join(", ", missing) + " mà mô hình cần", null, null);
                return;
            }
            int n = table.size();
            updateProgress(jobId, 0, n);
            double[] actual = new double[n];
            double[] predicted = new double[n];
            int failed = 0;
            try (OnnxModel onnx = OnnxModel.load(inputs.onnxBytes(), features)) {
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
                    updateProgress(jobId, end, n);
                }
            }
            if (failed > 0) {
                recordFailure(jobId, failed + " mẫu trả giá trị không hữu hạn; kết quả không được xếp hạng", n, failed);
                return;
            }
            RegressionMetrics metrics = RegressionMetrics.of(actual, predicted);
            Map<Long, String> routeLabels = loadRouteLabels();
            String breakdownJson = objectMapper.writeValueAsString(computeBreakdown(table, actual, predicted, routeLabels));
            tx.executeWithoutResult(status -> {
                EvaluationJob job = jobs.findById(jobId).orElseThrow();
                ModelVersion model = models.findById(job.getModelVersionId()).orElseThrow();
                boolean isCurrentSet = testSets.findByCurrentTrue()
                        .map(set -> set.getId().equals(job.getTestSetId())).orElse(false);
                job.succeed(n, metrics, breakdownJson, clock.instant());
                if (isCurrentSet || model.getStatus() != ModelVersion.Status.EVALUATED) {
                    model.markEvaluated();
                }
            });
        } catch (Exception ex) {
            log.warn("Evaluation job {} failed", jobId, ex);
            recordFailure(jobId, "Lỗi khi chạy mô hình: " + ex.getMessage(), null, null);
        }
    }

    private void updateProgress(long jobId, int processed, int total) {
        tx.executeWithoutResult(status -> jdbc.update(
                "update evaluation_job set processed_count = ?, total_count = ? where id = ?",
                processed, total, jobId));
    }

    private void recordFailure(long jobId, String message, Integer samples, Integer failed) {
        tx.executeWithoutResult(status -> {
            EvaluationJob job = jobs.findById(jobId).orElseThrow();
            ModelVersion model = models.findById(job.getModelVersionId()).orElseThrow();
            boolean isCurrentSet = testSets.findByCurrentTrue()
                    .map(set -> set.getId().equals(job.getTestSetId())).orElse(true);
            job.fail(message, samples, failed, clock.instant());
            if (isCurrentSet) {
                model.markEvaluationFailed(message);
            }
        });
    }

    private Map<Long, String> loadRouteLabels() {
        Map<Long, String> labels = new LinkedHashMap<>();
        for (Route route : routes.findAll()) {
            String label = "Tuyến " + route.getCode() + " · " + route.getName();
            if (route.getId() != null) {
                labels.put(route.getId(), label);
            }
            if (route.getExternalId() != null) {
                labels.putIfAbsent(route.getExternalId(), label);
            }
        }
        return labels;
    }

    private static EvaluationBreakdown computeBreakdown(CsvTable table, double[] actual, double[] predicted,
            Map<Long, String> routeLabels) {
        Map<String, List<double[]>> byHour = new LinkedHashMap<>();
        byHour.put("Cao điểm sáng (06:00–09:00)", new ArrayList<>());
        byHour.put("Giữa ngày (09:00–16:00)", new ArrayList<>());
        byHour.put("Cao điểm chiều (16:00–19:00)", new ArrayList<>());
        byHour.put("Ngoài giờ (19:00–06:00)", new ArrayList<>());

        Map<String, List<double[]>> byHorizon = new LinkedHashMap<>();
        byHorizon.put("Ngắn (0–5 phút)", new ArrayList<>());
        byHorizon.put("Trung bình (5–15 phút)", new ArrayList<>());
        byHorizon.put("Xa (> 15 phút)", new ArrayList<>());

        Map<String, List<double[]>> byRoute = new LinkedHashMap<>();
        boolean hasHour = table.has("hour");
        boolean hasRoute = table.has("route_id");
        for (int i = 0; i < table.size(); i++) {
            double[] pair = new double[] {actual[i], predicted[i]};
            if (hasHour) {
                int hour = (int) Math.round(Double.parseDouble(table.value(i, "hour")));
                String band = (hour >= 6 && hour < 9) ? "Cao điểm sáng (06:00–09:00)"
                        : (hour >= 9 && hour < 16) ? "Giữa ngày (09:00–16:00)"
                        : (hour >= 16 && hour < 19) ? "Cao điểm chiều (16:00–19:00)"
                        : "Ngoài giờ (19:00–06:00)";
                byHour.get(band).add(pair);
            }
            String horizon = actual[i] <= 5.0 ? "Ngắn (0–5 phút)"
                    : actual[i] <= 15.0 ? "Trung bình (5–15 phút)" : "Xa (> 15 phút)";
            byHorizon.get(horizon).add(pair);
            if (hasRoute) {
                long routeId = Math.round(Double.parseDouble(table.value(i, "route_id")));
                String routeKey = routeLabels.getOrDefault(routeId, "Tuyến ID " + routeId);
                byRoute.computeIfAbsent(routeKey, k -> new ArrayList<>()).add(pair);
            }
        }
        List<BreakdownBucket> allRouteBuckets = toBuckets(byRoute, true);
        Double equityGap = computeRouteEquityGap(allRouteBuckets);
        List<BreakdownBucket> routeRows = allRouteBuckets.stream()
                .sorted(Comparator.comparingInt(BreakdownBucket::samples).reversed())
                .limit(12)
                .toList();
        return new EvaluationBreakdown(toBuckets(byHour, true), routeRows, toBuckets(byHorizon, true), equityGap);
    }

    /** Ch.10 Responsible AI: ratio of 90th-percentile route MAE to median route MAE (1.0 = perfectly equitable). */
    private static Double computeRouteEquityGap(List<BreakdownBucket> routeBuckets) {
        double[] maes = routeBuckets.stream()
                .filter(b -> b.samples() >= 5)
                .mapToDouble(BreakdownBucket::mae)
                .sorted()
                .toArray();
        if (maes.length < 2) {
            return null;
        }
        double median = maes[maes.length / 2];
        if (median <= 1e-6) {
            return null;
        }
        int p90Idx = Math.min(maes.length - 1, (int) Math.floor(0.90 * (maes.length - 1)));
        return Math.round((maes[p90Idx] / median) * 100.0) / 100.0;
    }

    private static List<BreakdownBucket> toBuckets(Map<String, List<double[]>> grouped, boolean dropEmpty) {
        List<BreakdownBucket> out = new ArrayList<>();
        for (var entry : grouped.entrySet()) {
            List<double[]> rows = entry.getValue();
            if (rows.isEmpty()) {
                if (!dropEmpty) {
                    out.add(new BreakdownBucket(entry.getKey(), 0, 0, 0, 0.0, 0.0));
                }
                continue;
            }
            double absSum = 0;
            double sqSum = 0;
            double actualSum = 0;
            double predSum = 0;
            for (double[] pair : rows) {
                actualSum += pair[0];
                predSum += pair[1];
                double err = pair[1] - pair[0];
                absSum += Math.abs(err);
                sqSum += err * err;
            }
            int count = rows.size();
            double mae = Math.round((absSum / count) * 1000.0) / 1000.0;
            double rmse = Math.round(Math.sqrt(sqSum / count) * 1000.0) / 1000.0;
            double meanActual = Math.round((actualSum / count) * 100.0) / 100.0;
            double meanPredicted = Math.round((predSum / count) * 100.0) / 100.0;
            out.add(new BreakdownBucket(entry.getKey(), count, mae, rmse, meanActual, meanPredicted));
        }
        return out;
    }

    @Transactional(readOnly = true)
    public List<JobRow> jobs(int limit) {
        return toRows(jobs.findAllByOrderByCreatedAtDesc(PageRequest.of(0, Math.clamp(limit, 1, 200))));
    }

    @Transactional(readOnly = true)
    public List<JobRow> succeededJobs() {
        return toRows(jobs.findByStatusOrderByFinishedAtDesc(EvaluationJob.Status.SUCCEEDED));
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
                            job.getFinishedAt(), parseBreakdown(job.getBreakdownJson()));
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

    private EvaluationBreakdown parseBreakdown(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        try {
            return objectMapper.readValue(json, EvaluationBreakdown.class);
        } catch (RuntimeException ex) {
            log.warn("Could not read breakdown JSON", ex);
            return null;
        }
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
                            job.getProcessedCount(), job.getTotalCount(),
                            job.getMae(), job.getRmse(), job.getR2(), job.getMessage(), job.getCreatedAt(),
                            job.getFinishedAt());
                })
                .toList();
    }
}
