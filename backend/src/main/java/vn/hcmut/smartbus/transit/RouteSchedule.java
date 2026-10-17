package vn.hcmut.smartbus.transit;

import java.time.LocalTime;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** One departure in a direction's timetable ("biểu đồ giờ"). */
@Entity
@Table(name = "route_schedule")
public class RouteSchedule {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "route_id", nullable = false)
    private Long routeId;

    @Column(nullable = false)
    private int direction;

    @Column(name = "departure_time", nullable = false)
    private LocalTime departureTime;

    protected RouteSchedule() {
    }

    public RouteSchedule(Long routeId, int direction, LocalTime departureTime) {
        this.routeId = routeId;
        this.direction = direction;
        this.departureTime = departureTime;
    }

    public Long getRouteId() {
        return routeId;
    }

    public int getDirection() {
        return direction;
    }

    public LocalTime getDepartureTime() {
        return departureTime;
    }
}
