package vn.hcmut.smartbus.transit;

import java.util.Collection;
import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RouteStopRepository extends JpaRepository<RouteStop, Long> {

    List<RouteStop> findByRouteIdOrderByDirectionAscSeqAsc(Long routeId);

    List<RouteStop> findByRouteIdAndDirectionOrderBySeqAsc(Long routeId, int direction);

    List<RouteStop> findByStationIdOrderByRouteIdAscDirectionAsc(Long stationId);

    List<RouteStop> findByRouteIdInOrderByRouteIdAscDirectionAscSeqAsc(Collection<Long> routeIds);

    @Query("select count(rs) from RouteStop rs where rs.routeId = :routeId and rs.direction = :direction")
    long countStops(@Param("routeId") Long routeId, @Param("direction") int direction);

    @Query("""
            select rs.routeId as routeId, rs.direction as direction, count(rs) as count
            from RouteStop rs where rs.routeId in :routeIds
            group by rs.routeId, rs.direction""")
    List<RouteDirectionStopCount> countStopsByRoutes(@Param("routeIds") Collection<Long> routeIds);

    interface RouteDirectionStopCount {
        Long getRouteId();
        int getDirection();
        long getCount();
    }

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("delete from RouteStop rs where rs.routeId = :routeId and rs.direction = :direction")
    void deleteDirection(@Param("routeId") Long routeId, @Param("direction") int direction);

    /** One row per station and route passing through it, for the "Tuyến đi qua" column of the Admin list. */
    @Query("""
            select distinct rs.stationId as stationId, r.code as code
            from RouteStop rs join Route r on r.id = rs.routeId
            where rs.stationId in :stationIds""")
    List<StationRouteCode> findRouteCodes(@Param("stationIds") Collection<Long> stationIds);

    interface StationRouteCode {

        Long getStationId();

        String getCode();
    }
}
