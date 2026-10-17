package vn.hcmut.smartbus.transit;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** One stop of a route direction; {@code pathFromPrev} is the encoded road geometry from the previous stop. */
@Entity
@Table(name = "route_stop")
public class RouteStop {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "route_id", nullable = false)
    private Long routeId;

    @Column(nullable = false)
    private int direction;

    @Column(nullable = false)
    private int seq;

    @Column(name = "station_id", nullable = false)
    private Long stationId;

    @Column(name = "distance_m", nullable = false)
    private double distanceM;

    @Column(name = "path_from_prev", nullable = false)
    private String pathFromPrev = "";

    protected RouteStop() {
    }

    public RouteStop(Long routeId, int direction, int seq, Long stationId, double distanceM, String pathFromPrev) {
        this.routeId = routeId;
        this.direction = direction;
        this.seq = seq;
        this.stationId = stationId;
        this.distanceM = distanceM;
        this.pathFromPrev = pathFromPrev == null ? "" : pathFromPrev;
    }

    public Long getId() {
        return id;
    }

    public Long getRouteId() {
        return routeId;
    }

    public int getDirection() {
        return direction;
    }

    public int getSeq() {
        return seq;
    }

    public Long getStationId() {
        return stationId;
    }

    public double getDistanceM() {
        return distanceM;
    }

    /** New position along the direction and new geometry from the previous stop, after a station moved. */
    public void reshape(double distanceM, String pathFromPrev) {
        this.distanceM = distanceM;
        this.pathFromPrev = pathFromPrev == null ? "" : pathFromPrev;
    }

    public String getPathFromPrev() {
        return pathFromPrev;
    }
}
