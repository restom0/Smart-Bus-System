package vn.hcmut.smartbus.evaluation;

import java.util.Optional;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Runs queued evaluation jobs in the background; jobs whose worker lease expired (or lacked a lease) are reclaimed
 * safely across multiple backend instances without resetting jobs actively executing on peer replicas.
 */
@Component
public class EvaluationWorker implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(EvaluationWorker.class);

    private final EvaluationService evaluations;

    public EvaluationWorker(EvaluationService evaluations) {
        this.evaluations = evaluations;
    }

    @Override
    public void run(ApplicationArguments args) {
        evaluations.requeueInterrupted();
    }

    @Scheduled(fixedDelayString = "${smartbus.evaluation.poll-interval:PT5S}", initialDelayString = "PT10S")
    public void drain() {
        Optional<Long> next;
        while ((next = evaluations.claimNext()).isPresent()) {
            long jobId = next.get();
            try {
                evaluations.run(jobId);
            } catch (RuntimeException ex) {
                log.error("Evaluation job {} crashed", jobId, ex);
            }
        }
    }
}
