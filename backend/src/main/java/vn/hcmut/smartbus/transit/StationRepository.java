package vn.hcmut.smartbus.transit;

import java.util.List;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface StationRepository extends JpaRepository<Station, Long> {

    @Query("""
            select s from Station s
            where s.status = vn.hcmut.smartbus.transit.RecordStatus.ACTIVE and s.searchKey like concat('%', :key, '%')
            order by s.name, s.id""")
    List<Station> searchActive(@Param("key") String key, Pageable page);

    /** Admin list: name or address like the public search, or part of the station code. */
    @Query("""
            select s from Station s
            where (:key = '' or s.searchKey like concat('%', :key, '%') or lower(s.code) like concat('%', :code, '%'))
            order by s.name, s.id""")
    List<Station> searchAll(@Param("key") String key, @Param("code") String code, Pageable page);

    List<Station> findByStatus(RecordStatus status);

    boolean existsByCodeIgnoreCase(String code);

    boolean existsByCodeIgnoreCaseAndIdNot(String code, Long id);

    @Query("select lower(s.code) from Station s")
    List<String> findAllCodesLowercase();
}
