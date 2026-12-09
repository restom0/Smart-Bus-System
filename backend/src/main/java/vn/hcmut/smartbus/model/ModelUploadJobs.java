package vn.hcmut.smartbus.model;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import jakarta.annotation.PreDestroy;
import vn.hcmut.smartbus.common.ApiException;
import vn.hcmut.smartbus.common.TextLimits;
import vn.hcmut.smartbus.model.ModelDtos.ImportResult;
import vn.hcmut.smartbus.model.ModelDtos.UploadJob;

/**
 * UC-07 upload as a background job. Checking a package (ONNX session for the trial run) and storing it can take
 * minutes for a large Random Forest, longer than a request should stay open behind a proxy. The upload request only
 * queues the package; the client polls {@link #get}. One worker runs packages one at a time, so two trial runs never
 * compete for the CPU and the evaluation worker keeps a core.
 *
 * <p>Jobs live in memory: the app runs as a single instance. A restart drops queued and finished jobs; a package
 * whose transaction had not committed leaves nothing stored (FR-11), and one that committed shows in the model list.
 */
@Component
public class ModelUploadJobs {

    public enum Status { QUEUED, CHECKING, SAVING, DONE, FAILED }

    private static final Logger log = LoggerFactory.getLogger(ModelUploadJobs.class);
    static final String FAILED_MESSAGE = "Lỗi máy chủ khi kiểm tra hoặc lưu gói; không có dữ liệu nào được lưu. Thử nhập lại.";

    private final ModelService models;
    private final Clock clock;
    private final Duration keepFinished;
    private final ThreadPoolExecutor worker;
    private final Map<String, Job> jobs = new ConcurrentHashMap<>();
    /** Queue order: two packages can arrive within the same clock tick. */
    private final AtomicLong sequence = new AtomicLong();

    public ModelUploadJobs(ModelService models, Clock clock,
            @Value("${smartbus.model.upload-queue-size:3}") int queueSize,
            @Value("${smartbus.model.upload-keep-minutes:60}") long keepMinutes) {
        this.models = models;
        this.clock = clock;
        this.keepFinished = Duration.ofMinutes(keepMinutes);
        this.worker = new ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(queueSize), r -> {
            Thread thread = new Thread(r, "model-upload");
            thread.setDaemon(true);
            return thread;
        });
    }

    /** Queues the package; 429 when the queue is full (nothing is kept). */
    public UploadJob submit(String fileName, byte[] zip, String user) {
        purgeFinished();
        Job job = new Job(UUID.randomUUID().toString(), sequence.incrementAndGet(), TextLimits.fileName(fileName),
                zip.length, user, clock.instant());
        jobs.put(job.id, job);
        try {
            worker.execute(() -> run(job, fileName, zip));
        } catch (RejectedExecutionException ex) {
            jobs.remove(job.id);
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "UPLOAD_QUEUE_FULL",
                    "Đang có nhiều gói chờ kiểm tra; thử lại sau ít phút", List.of());
        }
        return view(job);
    }

    /** Only the user who uploaded the package can read its job; others get 404 like an unknown id. */
    public UploadJob get(String id, String user) {
        purgeFinished();
        Job job = jobs.get(id);
        if (job == null || !job.user.equals(user)) {
            throw ApiException.notFound("Không tìm thấy tác vụ nhập gói (đã hết hạn hoặc máy chủ vừa khởi động lại)");
        }
        return view(job);
    }

    private void run(Job job, String fileName, byte[] zip) {
        job.startedAt = clock.instant();
        job.status = Status.CHECKING;
        try {
            ImportResult result = models.upload(fileName, zip, job.user, () -> job.status = Status.SAVING);
            job.result = result;
            job.status = Status.DONE;
        } catch (RuntimeException ex) {
            log.error("Model upload job {} ({}) failed", job.id, job.fileName, ex);
            job.error = ex instanceof ApiException api ? api.getMessage() : FAILED_MESSAGE;
            job.status = Status.FAILED;
        } finally {
            job.finishedAt = clock.instant();
        }
    }

    private UploadJob view(Job job) {
        Status status = job.status;
        Integer ahead = null;
        if (status == Status.QUEUED) {
            ahead = (int) jobs.values().stream()
                    .filter(other -> other != job && other.status != Status.DONE && other.status != Status.FAILED
                            && (other.status != Status.QUEUED || other.order < job.order))
                    .count();
        }
        return new UploadJob(job.id, job.fileName, job.sizeBytes, status, ahead, job.queuedAt, job.startedAt,
                job.finishedAt, job.result, job.error);
    }

    private void purgeFinished() {
        Instant cutoff = clock.instant().minus(keepFinished);
        jobs.values().removeIf(job -> job.finishedAt != null && job.finishedAt.isBefore(cutoff));
    }

    @PreDestroy
    void stop() {
        worker.shutdownNow();
    }

    private static final class Job {
        final String id;
        final long order;
        final String fileName;
        final long sizeBytes;
        final String user;
        final Instant queuedAt;
        volatile Status status = Status.QUEUED;
        volatile Instant startedAt;
        volatile Instant finishedAt;
        volatile ImportResult result;
        volatile String error;

        Job(String id, long order, String fileName, long sizeBytes, String user, Instant queuedAt) {
            this.id = id;
            this.order = order;
            this.fileName = fileName;
            this.sizeBytes = sizeBytes;
            this.user = user;
            this.queuedAt = queuedAt;
        }
    }
}
