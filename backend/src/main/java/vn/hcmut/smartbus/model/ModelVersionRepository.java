package vn.hcmut.smartbus.model;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ModelVersionRepository extends JpaRepository<ModelVersion, Long> {

    boolean existsByCodeIgnoreCase(String code);

    List<ModelVersion> findAllByOrderByUploadedAtDesc();
}
