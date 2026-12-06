package vn.hcmut.smartbus.prediction;

import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.annotation.PreDestroy;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import tools.jackson.databind.ObjectMapper;

import vn.hcmut.smartbus.config.AppProperties;
import vn.hcmut.smartbus.model.ModelActivation;
import vn.hcmut.smartbus.model.ModelActivationRepository;
import vn.hcmut.smartbus.model.ModelArtifactStore;
import vn.hcmut.smartbus.model.ModelMetadata;
import vn.hcmut.smartbus.model.ModelVersion;
import vn.hcmut.smartbus.model.ModelVersionRepository;

/**
 * The Random Forest version that serves predictions (FR-09): the target of the latest activation. Checked again
 * every {@code smartbus.prediction.model-refresh}, so every backend instance follows an activation. Requests hold a
 * {@link Lease} on the model they use; a replaced model is closed only after the last of them has finished.
 */
@Component
public class ActiveModelProvider {

    private static final Logger log = LoggerFactory.getLogger(ActiveModelProvider.class);

    private final ModelActivationRepository activations;
    private final ModelVersionRepository models;
    private final ModelArtifactStore artifacts;
    private final AppProperties properties;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private volatile LoadedModel current;
    private volatile Instant checkedAt = Instant.EPOCH;

    public ActiveModelProvider(ModelActivationRepository activations, ModelVersionRepository models,
            ModelArtifactStore artifacts, AppProperties properties, ObjectMapper objectMapper, Clock clock) {
        this.activations = activations;
        this.models = models;
        this.artifacts = artifacts;
        this.properties = properties;
        this.objectMapper = objectMapper;
        this.clock = clock;
    }

    /** The serving model for one request; close the lease when the request no longer needs the model. */
    public Lease lease() {
        if (clock.instant().isAfter(checkedAt.plus(properties.prediction().modelRefresh()))) {
            refresh();
        }
        while (true) {
            LoadedModel model = current;
            if (model == null) {
                return Lease.EMPTY;
            }
            if (model.acquire()) {
                return new Lease(model);
            }
            // Replaced and closed between reading and acquiring it: take the model that replaced it.
        }
    }

    /**
     * Called by an activation or rollback on this instance. Takes effect when its transaction commits, so a request
     * in between cannot load the previous version again and keep it until the next refresh.
     */
    public void invalidate() {
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    checkedAt = Instant.EPOCH;
                }
            });
        } else {
            checkedAt = Instant.EPOCH;
        }
    }

    private synchronized void refresh() {
        if (!clock.instant().isAfter(checkedAt.plus(properties.prediction().modelRefresh()))) {
            return;
        }
        checkedAt = clock.instant();
        LoadedModel loaded = current;
        try {
            Long activeId = activations.findTopByOrderByIdDesc().map(ModelActivation::getNewModelId).orElse(null);
            if (activeId == null) {
                replace(null);
                return;
            }
            if (loaded != null && loaded.modelId() == activeId) {
                return;
            }
            ModelVersion version = models.findById(activeId).orElseThrow();
            OnnxModel model = OnnxModel.load(artifacts.load(activeId), version.features());
            Double calibratedSpread = readValidationDouble(version.getMetadataJson(), "avg_plus_minus_min");
            Double conformalOffset = readValidationDouble(version.getMetadataJson(), "conformal_q80_offset");
            replace(new LoadedModel(activeId, version.getCode(), version.getFamily(), calibratedSpread,
                    conformalOffset, model));
            log.info("Serving model {}", version.getCode());
        } catch (Exception ex) {
            log.error("Could not refresh active model; keeping {}", loaded == null ? "none" : loaded.code(), ex);
        }
    }

    private Double readValidationDouble(String metadataJson, String key) {
        if (metadataJson == null || metadataJson.isBlank()) {
            return null;
        }
        try {
            ModelMetadata meta = objectMapper.readValue(metadataJson, ModelMetadata.class);
            if (meta != null && meta.validation() != null) {
                Object raw = meta.validation().get(key);
                if (raw instanceof Number n && Double.isFinite(n.doubleValue()) && n.doubleValue() >= 0) {
                    return n.doubleValue();
                }
            }
        } catch (RuntimeException ignored) {
        }
        return null;
    }

    @PreDestroy
    void shutdown() {
        replace(null);
    }

    private void replace(LoadedModel next) {
        LoadedModel previous = current;
        current = next;
        if (previous != null && (next == null || previous.modelId() != next.modelId())) {
            previous.retire();
        }
    }

    /** A loaded version and the number of requests using it; once replaced, the last user closes it. */
    public static final class LoadedModel {

        private final long modelId;
        private final String code;
        private final ModelVersion.Family family;
        private final Double calibratedSpread;
        private final Double conformalQ80Offset;
        private final OnnxModel model;
        /** Requests holding the model, or -1 once it is closed. */
        private final AtomicInteger users = new AtomicInteger();
        private volatile boolean retired;

        LoadedModel(long modelId, String code, OnnxModel model) {
            this(modelId, code, ModelVersion.Family.RANDOM_FOREST, null, null, model);
        }

        LoadedModel(long modelId, String code, ModelVersion.Family family, Double calibratedSpread, OnnxModel model) {
            this(modelId, code, family, calibratedSpread, null, model);
        }

        LoadedModel(long modelId, String code, ModelVersion.Family family, Double calibratedSpread,
                Double conformalQ80Offset, OnnxModel model) {
            this.modelId = modelId;
            this.code = code;
            this.family = family;
            this.calibratedSpread = calibratedSpread;
            this.conformalQ80Offset = conformalQ80Offset;
            this.model = model;
        }

        public long modelId() {
            return modelId;
        }

        public String code() {
            return code;
        }

        public ModelVersion.Family family() {
            return family;
        }

        public Double calibratedSpread() {
            return calibratedSpread;
        }

        public Double conformalQ80Offset() {
            return conformalQ80Offset;
        }

        public OnnxModel model() {
            return model;
        }

        boolean acquire() {
            for (int count = users.get(); count >= 0; count = users.get()) {
                if (users.compareAndSet(count, count + 1)) {
                    return true;
                }
            }
            return false;
        }

        void release() {
            if (users.decrementAndGet() == 0 && retired && users.compareAndSet(0, -1)) {
                model.close();
            }
        }

        void retire() {
            retired = true;
            if (users.compareAndSet(0, -1)) {
                model.close();
            }
        }

        boolean closed() {
            return users.get() < 0;
        }
    }

    /** One request's use of the serving model; empty when no version is active or loadable (UC-03 3a). */
    public static final class Lease implements AutoCloseable {

        static final Lease EMPTY = new Lease(null);

        private final LoadedModel model;
        private boolean released;

        Lease(LoadedModel model) {
            this.model = model;
        }

        public Optional<LoadedModel> model() {
            return Optional.ofNullable(model);
        }

        @Override
        public void close() {
            if (model != null && !released) {
                released = true;
                model.release();
            }
        }
    }
}
