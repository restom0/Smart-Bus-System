package vn.hcmut.smartbus.transit;

import java.text.Normalizer;
import java.time.Instant;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;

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
@Table(name = "route")
public class Route {

    /** Column sizes in V1__init_schema.sql. */
    public static final int MAX_NAME = 255;
    public static final int MAX_TYPE = 64;
    public static final int MAX_OPERATOR = 255;
    private static final int MAX_SEARCH_KEY = 600;

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "external_id")
    private Long externalId;

    @Column(nullable = false, unique = true)
    private String code;

    @Column(nullable = false)
    private String name;

    @Column(name = "search_key", nullable = false)
    private String searchKey;

    @Column(name = "route_type")
    private String routeType;

    @Column(name = "operator_name")
    private String operatorName;

    @Column(name = "ticket_price")
    private Integer ticketPrice;

    @Column(name = "distance_m")
    private Integer distanceM;

    @Column(name = "trip_minutes")
    private String tripMinutes;

    private String headway;

    @Column(name = "operating_start")
    private LocalTime operatingStart;

    @Column(name = "operating_end")
    private LocalTime operatingEnd;

    private String color;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private RecordStatus status = RecordStatus.ACTIVE;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt = Instant.now();

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    protected Route() {
    }

    public Route(String code, String name) {
        rename(code, name);
    }

    public void rename(String code, String name) {
        this.code = code.trim();
        this.name = storedName(name);
        this.searchKey = TextNormalizer.searchKey(this.code + " " + this.name);
        this.updatedAt = Instant.now();
    }

    /** Values that would not fit their column once stored as {@link #rename} and {@link #describe} store them. */
    public static List<FieldIssue> sizeIssues(String code, String name, String routeType, String operatorName) {
        List<FieldIssue> issues = new ArrayList<>();
        String stored = storedName(name);
        if (TextLimits.length(stored) > MAX_NAME) {
            issues.add(new FieldIssue("name", "Tên tuyến tối đa " + MAX_NAME + " ký tự"));
        } else if (TextLimits.length(TextNormalizer.searchKey((code == null ? "" : code.trim()) + " " + stored))
                > MAX_SEARCH_KEY) {
            issues.add(new FieldIssue("name", "Tên tuyến quá dài"));
        }
        String type = blankToNull(routeType);
        if (type != null && TextLimits.length(type) > MAX_TYPE) {
            issues.add(new FieldIssue("routeType", "Loại tuyến tối đa " + MAX_TYPE + " ký tự"));
        }
        String operator = blankToNull(operatorName);
        if (operator != null && TextLimits.length(operator) > MAX_OPERATOR) {
            issues.add(new FieldIssue("operatorName", "Đơn vị vận hành tối đa " + MAX_OPERATOR + " ký tự"));
        }
        return issues;
    }

    private static String storedName(String name) {
        return name == null ? "" : Normalizer.normalize(name.trim(), Normalizer.Form.NFC);
    }

    public void describe(String routeType, String operatorName, Integer ticketPrice, LocalTime operatingStart,
            LocalTime operatingEnd) {
        this.routeType = blankToNull(routeType);
        this.operatorName = blankToNull(operatorName);
        this.ticketPrice = ticketPrice;
        this.operatingStart = operatingStart;
        this.operatingEnd = operatingEnd;
        this.updatedAt = Instant.now();
    }

    public void deactivate() {
        this.status = RecordStatus.INACTIVE;
        this.updatedAt = Instant.now();
    }

    public void activate() {
        this.status = RecordStatus.ACTIVE;
        this.updatedAt = Instant.now();
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    /** Typical trip duration in minutes parsed from text such as "35" or "55 - 65" (lower bound). */
    public int typicalTripMinutes() {
        if (tripMinutes != null) {
            String digits = tripMinutes.replaceAll("^\\D*(\\d+).*$", "$1");
            if (digits.matches("\\d+")) {
                return Math.max(5, Integer.parseInt(digits));
            }
        }
        int distance = distanceM == null ? 10_000 : distanceM;
        return Math.max(5, (int) Math.round(distance / 1000.0 / 18.0 * 60));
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

    public String getRouteType() {
        return routeType;
    }

    public String getOperatorName() {
        return operatorName;
    }

    public Integer getTicketPrice() {
        return ticketPrice;
    }

    public Integer getDistanceM() {
        return distanceM;
    }

    public String getTripMinutes() {
        return tripMinutes;
    }

    public String getHeadway() {
        return headway;
    }

    public LocalTime getOperatingStart() {
        return operatingStart;
    }

    public LocalTime getOperatingEnd() {
        return operatingEnd;
    }

    public String getColor() {
        return color;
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
