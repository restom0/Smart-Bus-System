package vn.hcmut.smartbus.evaluation;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

public interface TestSetRepository extends JpaRepository<TestSet, Long> {

    Optional<TestSet> findByCurrentTrue();

    List<TestSet> findAllByOrderByCreatedAtDesc();

    boolean existsByCodeAndVersion(String code, int version);
}
