package vn.hcmut.smartbus.transit;

import java.time.LocalTime;
import java.util.Collection;
import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface RouteScheduleRepository extends JpaRepository<RouteSchedule, Long> {

    List<RouteSchedule> findByRouteIdOrderByDirectionAscDepartureTimeAsc(Long routeId);

    List<RouteSchedule> findByRouteIdInOrderByRouteIdAscDirectionAscDepartureTimeAsc(Collection<Long> routeIds);

    /** First and last departure of each route over both directions. */
    @Query("select rs.routeId as routeId, min(rs.departureTime) as first, max(rs.departureTime) as last"
            + " from RouteSchedule rs where rs.routeId in :routeIds group by rs.routeId")
    List<ScheduleSpan> findSpans(@Param("routeIds") Collection<Long> routeIds);

    interface ScheduleSpan {
        Long getRouteId();

        LocalTime getFirst();

        LocalTime getLast();
    }

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("delete from RouteSchedule rs where rs.routeId = :routeId")
    void deleteByRouteId(@Param("routeId") Long routeId);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("delete from RouteSchedule rs where rs.routeId = :routeId and rs.direction = :direction")
    void deleteByRouteIdAndDirection(@Param("routeId") Long routeId, @Param("direction") int direction);
}
