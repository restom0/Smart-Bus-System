package vn.hcmut.smartbus.transit;

import java.util.List;
import java.util.Optional;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RouteRepository extends JpaRepository<Route, Long> {

    @Query("""
            select r from Route r
            where r.status = vn.hcmut.smartbus.transit.RecordStatus.ACTIVE and r.searchKey like concat('%', :key, '%')
            order by length(r.code), r.code""")
    List<Route> searchActive(@Param("key") String key, Pageable page);

    @Query("""
            select r from Route r
            where (:key = '' or r.searchKey like concat('%', :key, '%'))
            order by length(r.code), r.code""")
    List<Route> searchAll(@Param("key") String key, Pageable page);

    Optional<Route> findByCode(String code);

    boolean existsByCodeIgnoreCase(String code);

    boolean existsByCodeIgnoreCaseAndIdNot(String code, Long id);

    List<Route> findByCodeIn(List<String> codes);
}
