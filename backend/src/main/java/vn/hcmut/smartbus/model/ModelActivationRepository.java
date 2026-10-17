package vn.hcmut.smartbus.model;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;

public interface ModelActivationRepository extends JpaRepository<ModelActivation, Long> {

    Optional<ModelActivation> findTopByOrderByIdDesc();

    List<ModelActivation> findAllByOrderByIdDesc();
}
