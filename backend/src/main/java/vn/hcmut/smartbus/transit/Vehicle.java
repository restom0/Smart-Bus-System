package vn.hcmut.smartbus.transit;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "vehicle")
public class Vehicle {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true)
    private String plate;

    @Column(name = "route_id")
    private Long routeId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private RecordStatus status = RecordStatus.ACTIVE;

    protected Vehicle() {
    }

    public Vehicle(String plate, Long routeId) {
        this.plate = plate;
        this.routeId = routeId;
    }

    /** Plates from GPS feeds vary in punctuation ("51B-302.31", "51B30231"); compare on letters and digits. */
    public static String normalizePlate(String plate) {
        return plate == null ? "" : plate.toUpperCase().replaceAll("[^A-Z0-9]", "");
    }

    public Long getId() {
        return id;
    }

    public String getPlate() {
        return plate;
    }

    public Long getRouteId() {
        return routeId;
    }

    public RecordStatus getStatus() {
        return status;
    }

    public boolean isActive() {
        return status == RecordStatus.ACTIVE;
    }
}
