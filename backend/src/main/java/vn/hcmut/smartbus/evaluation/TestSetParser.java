package vn.hcmut.smartbus.evaluation;

import java.io.IOException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

import vn.hcmut.smartbus.common.CsvTable;
import vn.hcmut.smartbus.common.TextLimits;
import vn.hcmut.smartbus.imports.ImportDtos.RecordError;
import vn.hcmut.smartbus.prediction.FeatureCatalog;

/**
 * FR-14 data checks on an evaluation CSV: required columns (trip_id, every catalogue feature, the label),
 * at least 2 samples, finite non-negative labels with some variance, no missing values, no duplicate rows.
 * The trip overlap with training data is checked by the caller.
 */
final class TestSetParser {

    static final int MIN_ROWS = 2;
    /** test_set_trip.trip_id and model_training_trip.trip_id are varchar(128). */
    static final int MAX_TRIP_ID = 128;
    static final List<String> REQUIRED_COLUMNS;

    static {
        List<String> columns = new ArrayList<>();
        columns.add(FeatureCatalog.TRIP_ID);
        columns.addAll(FeatureCatalog.FEATURES);
        columns.add(FeatureCatalog.LABEL);
        REQUIRED_COLUMNS = List.copyOf(columns);
    }

    private TestSetParser() {
    }

    static Parsed parse(byte[] content) {
        List<RecordError> errors = new ArrayList<>();
        CsvTable table;
        try {
            table = CsvTable.parse(content);
        } catch (IOException | IllegalArgumentException ex) {
            errors.add(new RecordError(null, null, "Không đọc được file CSV: " + ex.getMessage()));
            return new Parsed(null, errors, Set.of(), 0, null, null);
        }
        List<String> missing = REQUIRED_COLUMNS.stream().filter(column -> !table.has(column)).toList();
        for (String column : missing) {
            errors.add(new RecordError(1, column, "Thiếu cột " + column));
        }
        if (!missing.isEmpty()) {
            return new Parsed(table, errors, Set.of(), 0, null, null);
        }
        if (table.size() < MIN_ROWS) {
            errors.add(new RecordError(null, null, "Bộ test phải có ít nhất " + MIN_ROWS + " mẫu"));
        }
        Set<String> trips = new LinkedHashSet<>();
        Set<String> routes = new HashSet<>();
        Set<String> seen = new HashSet<>();
        Instant from = null;
        Instant to = null;
        double labelMin = Double.POSITIVE_INFINITY;
        double labelMax = Double.NEGATIVE_INFINITY;
        boolean hasTime = table.has(FeatureCatalog.OBSERVED_AT);
        boolean hasServiceDate = table.has(FeatureCatalog.SERVICE_DATE);
        for (int row = 0; row < table.size(); row++) {
            int line = CsvTable.lineNumber(row);
            boolean rowOk = true;
            String trip = table.value(row, FeatureCatalog.TRIP_ID);
            if (trip.isEmpty()) {
                errors.add(new RecordError(line, FeatureCatalog.TRIP_ID, "Thiếu trip_id"));
                rowOk = false;
            } else if (TextLimits.length(trip) > MAX_TRIP_ID) {
                errors.add(new RecordError(line, FeatureCatalog.TRIP_ID, "trip_id tối đa " + MAX_TRIP_ID + " ký tự"));
                rowOk = false;
            }
            if (hasServiceDate) {
                String sd = table.value(row, FeatureCatalog.SERVICE_DATE);
                if (sd == null || sd.isEmpty() || parseServiceDate(sd) == null) {
                    errors.add(new RecordError(line, FeatureCatalog.SERVICE_DATE,
                            "service_date phải đúng định dạng YYYY-MM-DD"));
                    rowOk = false;
                }
            }
            for (String feature : FeatureCatalog.FEATURES) {
                if (!isFinite(table.value(row, feature))) {
                    errors.add(new RecordError(line, feature, "Giá trị đặc trưng thiếu hoặc không phải số"));
                    rowOk = false;
                }
            }
            String labelText = table.value(row, FeatureCatalog.LABEL);
            if (!isFinite(labelText) || Double.parseDouble(labelText) < 0) {
                errors.add(new RecordError(line, FeatureCatalog.LABEL, "Nhãn phải là số hữu hạn, không âm"));
                rowOk = false;
            }
            if (!rowOk) {
                continue;
            }
            StringBuilder key = new StringBuilder();
            for (String column : REQUIRED_COLUMNS) {
                key.append(table.value(row, column)).append('|');
            }
            if (hasTime) {
                key.append(table.value(row, FeatureCatalog.OBSERVED_AT));
            }
            if (!seen.add(key.toString())) {
                errors.add(new RecordError(line, null, "Bản ghi trùng"));
                continue;
            }
            double label = Double.parseDouble(labelText);
            labelMin = Math.min(labelMin, label);
            labelMax = Math.max(labelMax, label);
            trips.add(trip);
            routes.add(table.value(row, "route_id"));
            if (hasTime) {
                Instant at = parseTime(table.value(row, FeatureCatalog.OBSERVED_AT));
                if (at != null) {
                    from = from == null || at.isBefore(from) ? at : from;
                    to = to == null || at.isAfter(to) ? at : to;
                }
            } else if (hasServiceDate) {
                LocalDate date = parseServiceDate(table.value(row, FeatureCatalog.SERVICE_DATE));
                if (date != null) {
                    Instant dayStart = date.atStartOfDay(FeatureCatalog.LOCAL_ZONE).toInstant();
                    Instant dayEnd = date.plusDays(1).atStartOfDay(FeatureCatalog.LOCAL_ZONE).minusSeconds(1).toInstant();
                    from = from == null || dayStart.isBefore(from) ? dayStart : from;
                    to = to == null || dayEnd.isAfter(to) ? dayEnd : to;
                }
            }
        }
        if (labelMax <= labelMin && table.size() >= MIN_ROWS) {
            errors.add(new RecordError(null, FeatureCatalog.LABEL,
                    "Nhãn không có biến thiên nên không tính được R²"));
        }
        return new Parsed(table, errors, trips, routes.size(), from, to);
    }

    private static boolean isFinite(String text) {
        if (text == null || text.isEmpty()) {
            return false;
        }
        try {
            return Double.isFinite(Double.parseDouble(text));
        } catch (NumberFormatException ex) {
            return false;
        }
    }

    private static LocalDate parseServiceDate(String text) {
        if (text == null || text.isEmpty()) {
            return null;
        }
        try {
            return LocalDate.parse(text.trim());
        } catch (DateTimeParseException ex) {
            return null;
        }
    }

    private static Instant parseTime(String text) {
        if (text == null || text.isEmpty()) {
            return null;
        }
        try {
            if (text.matches("\\d+(\\.\\d+)?")) {
                return Instant.ofEpochMilli(Math.round(Double.parseDouble(text) * 1000));
            }
            return Instant.parse(text.contains("T") ? (text.endsWith("Z") || text.contains("+") ? text : text + "Z")
                    : text.replace(' ', 'T') + "Z");
        } catch (DateTimeParseException ex) {
            return null;
        }
    }

    record Parsed(CsvTable table, List<RecordError> errors, Set<String> tripIds, int routeCount, Instant timeFrom,
            Instant timeTo) {

        boolean valid() {
            return errors.isEmpty();
        }
    }
}
