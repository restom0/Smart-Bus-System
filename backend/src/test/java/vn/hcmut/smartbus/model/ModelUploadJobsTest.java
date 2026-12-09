package vn.hcmut.smartbus.model;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

import vn.hcmut.smartbus.common.ApiException;
import vn.hcmut.smartbus.model.ModelDtos.ImportResult;
import vn.hcmut.smartbus.model.ModelDtos.UploadJob;
import vn.hcmut.smartbus.model.ModelUploadJobs.Status;

/** Background UC-07 upload: progress, ownership, a full queue and server errors (ModelService is mocked). */
class ModelUploadJobsTest {

    private final ModelService service = mock(ModelService.class);
    private ModelUploadJobs jobs;

    @AfterEach
    void stop() {
        if (jobs != null) {
            jobs.stop();
        }
    }

    @Test
    void reportsCheckingThenSavingThenTheResult() throws Exception {
        CountDownLatch inCheck = new CountDownLatch(1);
        CountDownLatch inSave = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        ImportResult result = new ImportResult("rf.zip", 3, true, List.of(), null, "queued");
        when(service.upload(eq("rf.zip"), any(), eq("ds"), any())).thenAnswer(call -> {
            inCheck.countDown();
            await(release);
            ((Runnable) call.getArgument(3)).run();
            inSave.countDown();
            return result;
        });
        jobs = new ModelUploadJobs(service, Clock.systemUTC(), 3, 60);

        UploadJob queued = jobs.submit("rf.zip", new byte[3], "ds");
        assertThat(queued.status()).isIn(Status.QUEUED, Status.CHECKING);
        assertThat(inCheck.await(5, TimeUnit.SECONDS)).isTrue();
        assertThat(jobs.get(queued.id(), "ds").status()).isEqualTo(Status.CHECKING);
        release.countDown();
        assertThat(inSave.await(5, TimeUnit.SECONDS)).isTrue();

        UploadJob done = waitFor(queued.id(), "ds");
        assertThat(done.status()).isEqualTo(Status.DONE);
        assertThat(done.result()).isEqualTo(result);
        assertThat(done.startedAt()).isNotNull();
        assertThat(done.finishedAt()).isNotNull();
    }

    @Test
    void anotherUserCannotReadTheJob() {
        when(service.upload(anyString(), any(), anyString(), any()))
                .thenReturn(new ImportResult("a.zip", 1, false, List.of(), null, null));
        jobs = new ModelUploadJobs(service, Clock.systemUTC(), 3, 60);
        UploadJob job = jobs.submit("a.zip", new byte[1], "ds");

        assertThatThrownBy(() -> jobs.get(job.id(), "someone-else"))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.status()).isEqualTo(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> jobs.get("no-such-job", "ds"))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.status()).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void fullQueueIsRefusedAndQueuedJobsKnowTheirPlace() throws Exception {
        CountDownLatch release = new CountDownLatch(1);
        CountDownLatch started = new CountDownLatch(1);
        when(service.upload(anyString(), any(), anyString(), any())).thenAnswer(call -> {
            started.countDown();
            await(release);
            return new ImportResult(call.getArgument(0), 1, false, List.of(), null, null);
        });
        jobs = new ModelUploadJobs(service, Clock.systemUTC(), 2, 60);
        jobs.submit("running.zip", new byte[1], "ds");
        assertThat(started.await(5, TimeUnit.SECONDS)).isTrue();
        UploadJob first = jobs.submit("first.zip", new byte[1], "ds");
        UploadJob second = jobs.submit("second.zip", new byte[1], "ds");

        assertThat(jobs.get(first.id(), "ds").ahead()).isEqualTo(1);
        assertThat(jobs.get(second.id(), "ds").ahead()).isEqualTo(2);
        assertThatThrownBy(() -> jobs.submit("third.zip", new byte[1], "ds"))
                .isInstanceOfSatisfying(ApiException.class,
                        ex -> assertThat(ex.status()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        release.countDown();
        assertThat(waitFor(second.id(), "ds").status()).isEqualTo(Status.DONE);
    }

    @Test
    void serverErrorBecomesFailedWithoutInternalDetail() throws Exception {
        when(service.upload(anyString(), any(), anyString(), any()))
                .thenThrow(new IllegalStateException("connection reset by db host 10.0.0.5"));
        jobs = new ModelUploadJobs(service, Clock.systemUTC(), 3, 60);
        UploadJob job = jobs.submit("rf.zip", new byte[1], "ds");

        UploadJob failed = waitFor(job.id(), "ds");
        assertThat(failed.status()).isEqualTo(Status.FAILED);
        assertThat(failed.error()).isEqualTo(ModelUploadJobs.FAILED_MESSAGE);
        assertThat(failed.result()).isNull();
    }

    @Test
    void finishedJobsExpire() throws Exception {
        when(service.upload(anyString(), any(), anyString(), any()))
                .thenReturn(new ImportResult("a.zip", 1, false, List.of(), null, null));
        MutableClock clock = new MutableClock(Instant.parse("2026-12-09T00:00:00Z"));
        jobs = new ModelUploadJobs(service, clock, 3, 60);
        UploadJob job = jobs.submit("a.zip", new byte[1], "ds");
        waitFor(job.id(), "ds");

        clock.now = clock.now.plus(Duration.ofMinutes(61));
        assertThatThrownBy(() -> jobs.get(job.id(), "ds")).isInstanceOf(ApiException.class);
    }

    private UploadJob waitFor(String id, String user) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5);
        UploadJob job = jobs.get(id, user);
        while ((job.status() != Status.DONE && job.status() != Status.FAILED) && System.nanoTime() < deadline) {
            Thread.sleep(10);
            job = jobs.get(id, user);
        }
        return job;
    }

    private static void await(CountDownLatch latch) throws InterruptedException {
        if (!latch.await(5, TimeUnit.SECONDS)) {
            throw new IllegalStateException("timed out");
        }
    }

    private static final class MutableClock extends Clock {
        volatile Instant now;

        MutableClock(Instant now) {
            this.now = now;
        }

        @Override
        public java.time.ZoneId getZone() {
            return java.time.ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
