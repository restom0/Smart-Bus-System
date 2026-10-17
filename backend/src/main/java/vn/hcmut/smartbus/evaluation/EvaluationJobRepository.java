package vn.hcmut.smartbus.evaluation;

import java.util.List;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EvaluationJobRepository extends JpaRepository<EvaluationJob, Long> {

    List<EvaluationJob> findAllByOrderByCreatedAtDesc(Pageable page);

    List<EvaluationJob> findByTestSetIdOrderByCreatedAtDesc(Long testSetId);

    List<EvaluationJob> findByModelVersionIdOrderByCreatedAtDesc(Long modelVersionId);

    List<EvaluationJob> findByStatus(EvaluationJob.Status status);

    long countByTestSetId(Long testSetId);
}
