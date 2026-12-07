package vn.hcmut.smartbus.common;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.Reader;
import java.io.StringReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVParser;
import org.apache.commons.csv.CSVRecord;

/** A UTF-8 CSV file with a header row, read fully into memory (uploads are capped at 100 MB). */
public final class CsvTable {

    private final List<String> header;
    private final Map<String, Integer> index;
    private final List<String[]> rows;

    private CsvTable(List<String> header, List<String[]> rows) {
        this.header = List.copyOf(header);
        this.rows = rows;
        Map<String, Integer> positions = new LinkedHashMap<>();
        for (int i = 0; i < header.size(); i++) {
            positions.put(header.get(i), i);
        }
        this.index = Collections.unmodifiableMap(positions);
    }

    public static CsvTable parse(byte[] content) throws IOException {
        return parseLimited(content, Integer.MAX_VALUE);
    }

    /** Streams only up to {@code maxRows} data rows so previews do not materialize multi-megabyte tables. */
    public static CsvTable parsePreview(byte[] content, int maxRows) throws IOException {
        return parseLimited(content, Math.max(0, maxRows));
    }

    private static CsvTable parseLimited(byte[] content, int maxRows) throws IOException {
        int offset = content.length >= 3
                && (content[0] & 0xFF) == 0xEF && (content[1] & 0xFF) == 0xBB && (content[2] & 0xFF) == 0xBF ? 3 : 0;
        CSVFormat format = CSVFormat.DEFAULT.builder()
                .setHeader()
                .setSkipHeaderRecord(true)
                .setTrim(true)
                .setIgnoreEmptyLines(true)
                .get();
        try (Reader reader = new InputStreamReader(new ByteArrayInputStream(content, offset, content.length - offset),
                StandardCharsets.UTF_8);
                CSVParser parser = format.parse(reader)) {
            List<String> header = parser.getHeaderNames().stream().map(name -> name.trim().toLowerCase()).toList();
            List<String[]> rows = new ArrayList<>();
            for (CSVRecord record : parser) {
                if (rows.size() >= maxRows) {
                    break;
                }
                String[] values = new String[header.size()];
                for (int i = 0; i < header.size(); i++) {
                    values[i] = i < record.size() ? record.get(i) : "";
                }
                rows.add(values);
            }
            return new CsvTable(header, rows);
        }
    }

    public List<String> header() {
        return header;
    }

    public boolean has(String column) {
        return index.containsKey(column);
    }

    public int size() {
        return rows.size();
    }

    public String value(int row, String column) {
        Integer position = index.get(column);
        return position == null ? "" : rows.get(row)[position];
    }

    public String[] row(int row) {
        return rows.get(row);
    }

    /** 1-based line number in the file for a data row (the header is line 1). */
    public static int lineNumber(int row) {
        return row + 2;
    }
}
