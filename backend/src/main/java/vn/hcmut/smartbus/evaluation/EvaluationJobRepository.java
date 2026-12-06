package vn.hcmut.smartbus.evaluation;

import java.util.Collection;
import java.util.List;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface EvaluationJobRepository extends JpaRepository<EvaluationJob, Long> {

    List<EvaluationJob> findAllByOrderByCreatedAtDesc(Pageable page);

    List<EvaluationJob> findByTestSetIdOrderByCreatedAtDesc(Long testSetId);

    List<EvaluationJob> findByModelVersionIdOrderByCreatedAtDesc(Long modelVersionId);

    List<EvaluationJob> findByStatusOrderByFinishedAtDesc(EvaluationJob.Status status);

    long countByTestSetId(Long testSetId);

    @Query("select j.testSetId as testSetId, count(j) as count from EvaluationJob j where j.testSetId in :ids group by j.testSetId")
    List<TestSetJobCount> countByTestSetIds(@Param("ids") Collection<Long> ids);

    interface TestSetJobCount {
        Long getTestSetId();
        long getCount();
    }
}
