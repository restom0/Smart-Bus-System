package vn.hcmut.smartbus.model;

import java.io.IOException;
import java.io.InputStream;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

import vn.hcmut.smartbus.evaluation.EvaluationDtos.TestSetImportOutcome;
import vn.hcmut.smartbus.evaluation.EvaluationWorker;
import vn.hcmut.smartbus.evaluation.TestSetService;
import vn.hcmut.smartbus.model.ModelDtos.ImportResult;

/**
 * Seeds a default evaluation test set, an active Random Forest model, and baseline models (Linear Regression,
 * Decision Tree, SVR) on first startup when the model registry is empty, so predictions and RF-vs-baseline
 * comparisons work out of the box in deployed environments.
 */
@Component
public class ModelBootstrap implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(ModelBootstrap.class);
    private static final String RESOURCE_ROOT = "bootstrap-models/";
    private static final String DEFAULT_TEST_SET_FILE = "test-set.csv";
    private static final String DEFAULT_RF_FILE = "rf.zip";
    private static final List<String> DEFAULT_BASELINES = List.of("lr.zip", "dt.zip", "svr.zip");
    private static final String BOOTSTRAP_USER = "system";

    private final ModelVersionRepository models;
    private final ModelService modelService;
    private final TestSetService testSets;
    private final EvaluationWorker evaluationWorker;
    private final boolean seedModels;

    public ModelBootstrap(ModelVersionRepository models, ModelService modelService, TestSetService testSets,
            EvaluationWorker evaluationWorker,
            @Value("${smartbus.bootstrap.seed-models:true}") boolean seedModels) {
        this.models = models;
        this.modelService = modelService;
        this.testSets = testSets;
        this.evaluationWorker = evaluationWorker;
        this.seedModels = seedModels;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (!seedModels) {
            return;
        }
        if (models.count() > 0) {
            return;
        }
        try {
            ensureCurrentTestSet();
            Long rfId = uploadPackage(DEFAULT_RF_FILE);
            for (String baseline : DEFAULT_BASELINES) {
                uploadPackage(baseline);
            }
            evaluationWorker.drain();
            if (rfId != null && modelService.history().isEmpty()) {
                modelService.activate(rfId, BOOTSTRAP_USER, null, "Kích hoạt mô hình Random Forest mặc định");
                log.info("Activated default Random Forest model id={} with {} baseline models", rfId,
                        DEFAULT_BASELINES.size());
            }
        } catch (Exception ex) {
            log.warn("Default model bootstrap skipped due to error: {}", ex.getMessage(), ex);
        }
    }

    private void ensureCurrentTestSet() throws IOException {
        if (testSets.current() != null) {
            return;
        }
        byte[] csv = readResource(DEFAULT_TEST_SET_FILE);
        if (csv == null) {
            log.warn("Bootstrap test set resource {}{} not found", RESOURCE_ROOT, DEFAULT_TEST_SET_FILE);
            return;
        }
        TestSetImportOutcome outcome = testSets.importTestSet("test-hcm", 1, "Bộ test mặc định (bootstrap)",
                DEFAULT_TEST_SET_FILE, csv, BOOTSTRAP_USER);
        if (outcome.accepted() && outcome.testSet() != null) {
            testSets.makeCurrent(outcome.testSet().id());
            log.info("Seeded default current test set id={}", outcome.testSet().id());
        } else {
            log.warn("Bootstrap test set rejected: {} errors", outcome.errorCount());
        }
    }

    private Long uploadPackage(String fileName) throws IOException {
        byte[] zip = readResource(fileName);
        if (zip == null) {
            log.warn("Bootstrap model resource {}{} not found", RESOURCE_ROOT, fileName);
            return null;
        }
        ImportResult result = modelService.upload(fileName, zip, BOOTSTRAP_USER);
        if (!result.accepted() || result.model() == null) {
            log.warn("Bootstrap model {} was not accepted: {}", fileName, result.checks());
            return null;
        }
        log.info("Seeded default model {} (id={}, family={})", result.model().code(), result.model().id(),
                result.model().family());
        return result.model().id();
    }

    private static byte[] readResource(String fileName) throws IOException {
        ClassPathResource resource = new ClassPathResource(RESOURCE_ROOT + fileName);
        if (!resource.exists()) {
            return null;
        }
        try (InputStream in = resource.getInputStream()) {
            return in.readAllBytes();
        }
    }
}
