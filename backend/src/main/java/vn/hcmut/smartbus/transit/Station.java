package vn.hcmut.smartbus.transit;

import java.text.Normalizer;
import java.time.Instant;
import java.util.Optional;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import vn.hcmut.smartbus.common.FieldIssue;
import vn.hcmut.smartbus.common.TextLimits;
import vn.hcmut.smartbus.common.TextNormalizer;

@Entity
@Table(name = "station")
public class Station {

    /** Column sizes in V1__init_schema.sql. */
    public static final int MAX_NAME = 255;
    public static final int MAX_ADDRESS = 512;
    private static final int MAX_SEARCH_KEY = 800;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "external_id")
    private Long externalId;

    /** FR-07 station code: the official MCPT code for seeded stations, unique ignoring case. */
    @Column(nullable = false, length = 32)
    private String code;

    @Column(nullable = false)
    private String name;

    private String address;

    @Column(nullable = false)
    private double lat;

    @Column(nullable = false)
    private double lng;

    @Column(name = "search_key", nullable = false)
    private String searchKey;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private RecordStatus status = RecordStatus.ACTIVE;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    protected Station() {
    }

    public Station(String code, String name, String address, double lat, double lng) {
        update(code, name, address, lat, lng);
    }

    public void update(String code, String name, String address, double lat, double lng) {
        this.code = stored(code);
        this.name = stored(name);
        this.address = storedAddress(address);
        this.lat = lat;
        this.lng = lng;
        this.searchKey = searchKey(this.name, this.address);
        this.updatedAt = Instant.now();
    }

    /**
     * The name or address that would not fit its column once stored as {@link #update} stores it (trimmed, NFC),
     * so a long value is reported on its own field or CSV line instead of failing the whole save.
     */
    public static Optional<FieldIssue> sizeIssue(String name, String address) {
        String storedName = stored(name);
        String storedAddress = storedAddress(address);
        if (TextLimits.length(storedName) > MAX_NAME) {
            return Optional.of(new FieldIssue("name", "Tên trạm tối đa " + MAX_NAME + " ký tự"));
        }
        if (storedAddress != null && TextLimits.length(storedAddress) > MAX_ADDRESS) {
            return Optional.of(new FieldIssue("address", "Địa chỉ tối đa " + MAX_ADDRESS + " ký tự"));
        }
        if (TextLimits.length(searchKey(storedName, storedAddress)) > MAX_SEARCH_KEY) {
            return Optional.of(new FieldIssue("address", "Tên và địa chỉ trạm quá dài"));
        }
        return Optional.empty();
    }

    private static String stored(String text) {
        return text == null ? "" : Normalizer.normalize(text.trim(), Normalizer.Form.NFC);
    }

    private static String storedAddress(String address) {
        return address == null || address.isBlank() ? null : stored(address);
    }

    private static String searchKey(String name, String address) {
        return TextNormalizer.searchKey(name + " " + (address == null ? "" : address));
    }

    public void deactivate() {
        this.status = RecordStatus.INACTIVE;
        this.updatedAt = Instant.now();
    }

    public void activate() {
        this.status = RecordStatus.ACTIVE;
        this.updatedAt = Instant.now();
    }

    public Long getId() {
        return id;
    }

    public Long getExternalId() {
        return externalId;
    }

    public String getCode() {
        return code;
    }

    public String getName() {
        return name;
    }

    public String getAddress() {
        return address;
    }

    public double getLat() {
        return lat;
    }

    public double getLng() {
        return lng;
    }

    public RecordStatus getStatus() {
        return status;
    }

    public boolean isActive() {
        return status == RecordStatus.ACTIVE;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
