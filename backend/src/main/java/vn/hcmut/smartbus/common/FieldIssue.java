package vn.hcmut.smartbus.common;

/** One failed check; {@code field} is a request path such as "outbound[3].stationId" or a CSV column. */
public record FieldIssue(String field, String message) {
}
