package vn.hcmut.smartbus.imports;

import java.util.List;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ImportErrorRepository extends JpaRepository<ImportError, Long> {

    List<ImportError> findByImportJobIdOrderByLineNoAscIdAsc(Long importJobId, Pageable page);

    long countByImportJobId(Long importJobId);
}
