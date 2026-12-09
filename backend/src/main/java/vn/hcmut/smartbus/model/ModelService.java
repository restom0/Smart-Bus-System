package vn.hcmut.smartbus.model;

import java.time.Clock;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import tools.jackson.databind.ObjectMapper;

import vn.hcmut.smartbus.common.ApiException;
import vn.hcmut.smartbus.common.FieldIssue;
import vn.hcmut.smartbus.common.TextLimits;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.JobRow;
import vn.hcmut.smartbus.evaluation.EvaluationJob;
import vn.hcmut.smartbus.evaluation.EvaluationService;
import vn.hcmut.smartbus.evaluation.TestSetService;
import vn.hcmut.smartbus.model.ModelDtos.ActivationRow;
import vn.hcmut.smartbus.model.ModelDtos.EvaluationSnapshot;
import vn.hcmut.smartbus.model.ModelDtos.ImportResult;
import vn.hcmut.smartbus.model.ModelDtos.ModelDetail;
import vn.hcmut.smartbus.model.ModelDtos.ModelSummary;
import vn.hcmut.smartbus.prediction.ActiveModelProvider;

/** UC-07 (upload, Data Scientist) and UC-09 (activate / roll back, Admin). */
@Service
public class ModelService {

    private final ModelVersionRepository models;
    private final ModelActivationRepository activations;
    private final ModelArtifactStore artifacts;
    private final ModelPackageValidator validator;
    private final EvaluationService evaluations;
    private final TestSetService testSets;
    private final ActiveModelProvider activeModels;
    private final JdbcTemplate jdbc;
    private final ObjectMapper objectMapper;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final boolean allowNonRfActivation;

    public ModelService(ModelVersionRepository models, ModelActivationRepository activations,
            ModelArtifactStore artifacts, ModelPackageValidator validator, EvaluationService evaluations,
            TestSetService testSets, ActiveModelProvider activeModels, JdbcTemplate jdbc, ObjectMapper objectMapper,
            PlatformTransactionManager transactionManager, Clock clock,
            @Value("${smartbus.model.allow-non-rf-activation:false}") boolean allowNonRfActivation) {
        this.models = models;
        this.activations = activations;
        this.artifacts = artifacts;
        this.validator = validator;
        this.evaluations = evaluations;
        this.testSets = testSets;
        this.activeModels = activeModels;
        this.jdbc = jdbc;
        this.objectMapper = objectMapper;
        this.tx = new TransactionTemplate(transactionManager);
        this.clock = clock;
        this.allowNonRfActivation = allowNonRfActivation;
    }

    /** FR-11: rejected packages are not stored and the serving model never changes on upload. */
    public ImportResult upload(String fileName, byte[] zip, String user) {
        return upload(fileName, zip, user, () -> { });
    }

    /** {@code beforeSave} runs once every check passed, right before the store transaction (job progress). */
    public ImportResult upload(String fileName, byte[] zip, String user, Runnable beforeSave) {
        // Unzip, protobuf verification, and ONNX trial run happen outside any DB transaction.
        ModelPackageValidator.Report report = validator.validate(zip);
        if (!report.accepted()) {
            return new ImportResult(fileName, zip.length, false, report.checks(), null, null);
        }
        beforeSave.run();
        return tx.execute(status -> {
            ModelMetadata metadata = report.metadata();
            String version = metadata.version().trim();
            if (models.existsByCodeIgnoreCase(version)) {
                List<ModelDtos.Check> rechecked = report.checks().stream()
                        .map(c -> ModelPackageValidator.CHECK_VERSION.equals(c.label())
                                ? new ModelDtos.Check(c.label(), false, "Mã phiên bản " + version + " đã tồn tại")
                                : c)
                        .toList();
                return new ImportResult(fileName, zip.length, false, rechecked, null, null);
            }
            ModelVersion model = models.save(new ModelVersion(metadata, report.algorithm().family(), report.metadataJson(),
                    TextLimits.fileName(fileName), zip.length, user));
            artifacts.save(model.getId(), report.onnx());
            artifacts.saveTrainingTrips(model.getId(), report.trainingTrips());
            String note = evaluations.enqueueForModel(model);
            return new ImportResult(fileName, zip.length, true, report.checks(),
                    summary(model, activeId(), Map.of(), currentTestSetId()), note);
        });
    }

    @Transactional(readOnly = true)
    public List<ModelSummary> list() {
        Long active = activeId();
        Long currentSetId = currentTestSetId();
        Map<Long, EvaluationSnapshot> snapshots = latestSnapshots(currentSetId);
        return models.findAllByOrderByUploadedAtDesc().stream()
                .map(model -> summary(model, active, snapshots, currentSetId)).toList();
    }

    @Transactional(readOnly = true)
    public ModelDetail detail(long modelId) {
        ModelVersion model = models.findById(modelId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy phiên bản mô hình"));
        Long active = activeId();
        Long currentSetId = currentTestSetId();
        Map<Long, EvaluationSnapshot> snapshots = latestSnapshots(currentSetId);
        ModelMetadata meta = parseMetadata(model.getMetadataJson());
        return new ModelDetail(
                summary(model, active, snapshots, currentSetId),
                model.getPackageSize(),
                meta == null ? null : meta.tripsSha256(),
                meta == null ? null : meta.trainSamples(),
                meta == null ? null : meta.libraryVersions(),
                meta == null ? null : meta.validation(),
                evaluations.jobsForModel(modelId));
    }

    @Transactional(readOnly = true)
    public List<ActivationRow> history() {
        List<ModelActivation> rows = activations.findAllByOrderByIdDesc();
        Map<Long, String> codes = models.findAll().stream()
                .collect(Collectors.toMap(ModelVersion::getId, ModelVersion::getCode));
        return rows.stream().map(row -> new ActivationRow(row.getId(), row.getAction(),
                row.getPreviousModelId() == null ? null : codes.get(row.getPreviousModelId()),
                codes.get(row.getNewModelId()), row.getPerformedBy(), row.getPerformedAt(), row.getReason())).toList();
    }

    /** UC-09: only an evaluated Random Forest (unless configured otherwise), after a successful trial run (step 4). */
    @Transactional
    public ModelSummary activate(long modelId, String user, Long expectedActivationId) {
        return activate(modelId, user, expectedActivationId, null);
    }

    @Transactional
    public ModelSummary activate(long modelId, String user, Long expectedActivationId, String reason) {
        lockActivations();
        ensureHistoryUnchanged(expectedActivationId, "xem lại phiên bản đang dùng rồi xác nhận lại");
        ModelVersion model = models.findById(modelId)
                .orElseThrow(() -> ApiException.notFound("Không tìm thấy phiên bản mô hình"));
        Long current = activeId();
        if (current != null && current == modelId) {
            throw ApiException.conflict("Phiên bản " + model.getCode() + " đang được kích hoạt");
        }
        ensureActivatable(model);
        activations.save(new ModelActivation(current, modelId, ModelActivation.Action.ACTIVATE, user, clock.instant(),
                reason));
        activeModels.invalidate();
        Long currentSetId = currentTestSetId();
        return summary(model, modelId, latestSnapshots(currentSetId), currentSetId);
    }

    /** UC-09 2b: back to the version that was active right before the current one. */
    @Transactional
    public ModelSummary rollback(String user, Long expectedActivationId) {
        return rollback(user, expectedActivationId, null);
    }

    @Transactional
    public ModelSummary rollback(String user, Long expectedActivationId, String reason) {
        lockActivations();
        ensureHistoryUnchanged(expectedActivationId, "xem lại phiên bản sẽ được khôi phục rồi xác nhận lại");
        ModelActivation latest = activations.findTopByOrderByIdDesc()
                .orElseThrow(() -> ApiException.conflict("Chưa có phiên bản nào được kích hoạt"));
        if (latest.getPreviousModelId() == null) {
            throw ApiException.conflict("Chưa có phiên bản kích hoạt trước đó để khôi phục");
        }
        ModelVersion target = models.findById(latest.getPreviousModelId()).orElseThrow();
        ensureActivatable(target);
        activations.save(new ModelActivation(latest.getNewModelId(), target.getId(), ModelActivation.Action.ROLLBACK,
                user, clock.instant(), reason));
        activeModels.invalidate();
        Long currentSetId = currentTestSetId();
        return summary(target, target.getId(), latestSnapshots(currentSetId), currentSetId);
    }

    @Transactional(readOnly = true)
    public List<JobRow> evaluationsOf(long modelId) {
        return evaluations.jobsForModel(modelId);
    }

    /**
     * The stored ONNX graph is checked again, so a version stored with a family its model does not have (uploaded
     * before the structure check existed) cannot serve either.
     */
    private void ensureActivatable(ModelVersion model) {
        if (!allowNonRfActivation && model.getFamily() != ModelVersion.Family.RANDOM_FOREST) {
            throw ApiException.invalid("Không thể kích hoạt", List.of(new FieldIssue("family",
                    "Chỉ kích hoạt được phiên bản Random Forest Regression")));
        }
        byte[] onnx = artifacts.load(model.getId());
        if (!allowNonRfActivation) {
            Optional<String> notForest;
            try {
                notForest = ModelAlgorithm.RANDOM_FOREST.structureProblem(OnnxStructure.parse(onnx));
            } catch (IllegalArgumentException ex) {
                notForest = Optional.of("Không đọc được cấu trúc ONNX: " + ex.getMessage());
            }
            if (notForest.isPresent()) {
                throw ApiException.invalid("Không thể kích hoạt", List.of(
                        new FieldIssue("family", "Chỉ kích hoạt được phiên bản Random Forest Regression"),
                        new FieldIssue("model", notForest.get())));
            }
        }
        if (model.getStatus() != ModelVersion.Status.EVALUATED) {
            throw ApiException.invalid("Không thể kích hoạt", List.of(new FieldIssue("status",
                    "Phiên bản chưa ở trạng thái Đã đánh giá")));
        }
        // P2-3: ensure the model has a SUCCEEDED evaluation on the current test set (if one is set).
        var currentSet = testSets.current();
        if (currentSet != null) {
            boolean evaluatedOnCurrent = evaluations.jobsForModel(model.getId()).stream()
                    .anyMatch(job -> job.testSetId() == currentSet.id()
                            && job.status() == EvaluationJob.Status.SUCCEEDED);
            if (!evaluatedOnCurrent) {
                throw ApiException.invalid("Không thể kích hoạt", List.of(new FieldIssue("status",
                        "Phiên bản chưa hoàn tất đánh giá trên bộ test hiện hành " + currentSet.label())));
            }
        }
        ModelDtos.Check trial = ModelPackageValidator.trialRun(onnx, model.features());
        if (!trial.passed()) {
            throw ApiException.invalid("Nạp hoặc chạy thử lỗi, giữ phiên bản đang kích hoạt",
                    List.of(new FieldIssue("model", trial.detail())));
        }
    }

    /**
     * Activations and rollbacks run one at a time until commit, so each one reads the version the previous one
     * left active and the history keeps one chain (two Admins at once, UC-09).
     */
    private void lockActivations() {
        jdbc.queryForObject("select 1 from pg_advisory_xact_lock(hashtext('model_activation'))", Integer.class);
    }

    /**
     * The Admin confirmed against the history they saw: its latest activation id, 0 when it was empty. If another
     * Admin activated or rolled back in between, the action is refused rather than applied to a state nobody saw.
     */
    private void ensureHistoryUnchanged(Long expectedActivationId, String hint) {
        if (expectedActivationId == null) {
            return;
        }
        long latest = activations.findTopByOrderByIdDesc().map(ModelActivation::getId).orElse(0L);
        if (latest != expectedActivationId) {
            throw ApiException.conflict("Lịch sử kích hoạt vừa thay đổi bởi thao tác khác; " + hint);
        }
    }

    private Long activeId() {
        return activations.findTopByOrderByIdDesc().map(ModelActivation::getNewModelId).orElse(null);
    }

    private Long currentTestSetId() {
        return Optional.ofNullable(testSets.current()).map(s -> s.id()).orElse(null);
    }

    /** Latest successful evaluation per model, preferring the current test set (jobs come newest first). */
    private Map<Long, EvaluationSnapshot> latestSnapshots(Long currentSetId) {
        long currentSet = currentSetId == null ? -1L : currentSetId;
        Map<Long, EvaluationSnapshot> result = new HashMap<>();
        for (JobRow job : evaluations.succeededJobs()) {
            EvaluationSnapshot existing = result.get(job.modelId());
            if (existing == null || (existing.testSetId() != currentSet && job.testSetId() == currentSet)) {
                result.put(job.modelId(), new EvaluationSnapshot(job.testSetId(), job.testSetCode(),
                        job.testSetVersion(), job.mae(), job.rmse(), job.r2(), job.sampleCount(), job.finishedAt()));
            }
        }
        return result;
    }

    private ModelMetadata parseMetadata(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        try {
            return objectMapper.readValue(json, ModelMetadata.class);
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private ModelSummary summary(ModelVersion model, Long activeId, Map<Long, EvaluationSnapshot> snapshots,
            Long currentSetId) {
        ModelMetadata meta = parseMetadata(model.getMetadataJson());
        String trainedAt = meta == null ? null : meta.trainedAt();
        Map<String, Object> hyperparameters = meta == null ? null : meta.hyperparameters();
        boolean familyAllowed = allowNonRfActivation || model.getFamily() == ModelVersion.Family.RANDOM_FOREST;
        EvaluationSnapshot snap = snapshots.get(model.getId());
        boolean evaluatedOnCurrent = currentSetId == null || (snap != null && snap.testSetId() == currentSetId);
        boolean activatable = familyAllowed && model.getStatus() == ModelVersion.Status.EVALUATED && evaluatedOnCurrent;
        return new ModelSummary(model.getId(), model.getCode(), model.getAlgorithm(), model.getFamily(),
                model.getStatus(), model.getStatusReason(), model.features(), model.getDataVersion(),
                model.getPipelineVersion(), trainedAt, hyperparameters, model.getPackageFileName(),
                model.getUploadedBy(), model.getUploadedAt(),
                activeId != null && activeId.equals(model.getId()), activatable, snap);
    }
}
