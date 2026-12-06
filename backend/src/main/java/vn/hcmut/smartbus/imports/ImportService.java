package vn.hcmut.smartbus.imports;

import java.io.IOException;
import java.sql.Types;
import java.text.Normalizer;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

import org.springframework.cache.CacheManager;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import vn.hcmut.smartbus.common.ApiException;
import vn.hcmut.smartbus.common.CsvTable;
import vn.hcmut.smartbus.common.FieldIssue;
import vn.hcmut.smartbus.common.TextLimits;
import vn.hcmut.smartbus.config.PlatformConfig;
import vn.hcmut.smartbus.transit.Station;
import vn.hcmut.smartbus.transit.StationRepository;

/** FR-08 import history and the station CSV import (operational data). */
@Service
public class ImportService {

    /** Errors per page of the import detail; every error is stored. */
    public static final int ERROR_PAGE_SIZE = 200;
    private static final int LIST_LIMIT = 100;
    private static final int INSERT_BATCH = 1_000;
    private static final int MAX_MESSAGE = 500; // import_error.message is varchar(500)
    private static final int MAX_TEST_SET_CODE = 64; // import_job.test_set_code

    private final ImportJobRepository jobs;
    private final ImportErrorRepository errors;
    private final StationRepository stations;
    private final JdbcTemplate jdbc;
    private final CacheManager cacheManager;
    private final Clock clock;

    public ImportService(ImportJobRepository jobs, ImportErrorRepository errors, StationRepository stations,
            JdbcTemplate jdbc, CacheManager cacheManager, Clock clock) {
        this.jobs = jobs;
        this.errors = errors;
        this.stations = stations;
        this.jdbc = jdbc;
        this.cacheManager = cacheManager;
        this.clock = clock;
    }

    /**
     * Records a finished import with all of its errors (called by the evaluation data import too). FR-08 shows
     * when the import began and ended, so callers pass the moment they started reading the file.
     */
    @Transactional
    public ImportJob record(ImportJob.Kind kind, String source, String user, Instant startedAt, ImportJob.Status status,
            int received, List<ImportDtos.RecordError> recordErrors, String testSetCode, Integer testSetVersion) {
        ImportJob job = new ImportJob(kind, TextLimits.fileName(source), user, startedAt);
        job.linkTestSet(TextLimits.clip(testSetCode, MAX_TEST_SET_CODE), testSetVersion);
        job.finish(status, received, recordErrors.size(), clock.instant());
        jobs.save(job);
        jdbc.batchUpdate("insert into import_error (import_job_id, line_no, field, message) values (?, ?, ?, ?)",
                recordErrors, INSERT_BATCH, (statement, error) -> {
                    statement.setLong(1, job.getId());
                    statement.setObject(2, error.lineNo(), Types.INTEGER);
                    statement.setString(3, error.field());
                    statement.setString(4, TextLimits.clip(error.message(), MAX_MESSAGE));
                });
        return job;
    }

    @Transactional(readOnly = true)
    public List<ImportDtos.ImportRow> list() {
        return jobs.findAllByOrderByStartedAtDesc(PageRequest.of(0, LIST_LIMIT)).stream()
                .map(ImportDtos.ImportRow::of).toList();
    }

    /** One page of the rejected records, by line; a page past the end shows the last one. */
    @Transactional(readOnly = true)
    public ImportDtos.ImportDetail detail(long id, int page) {
        ImportJob job = jobs.findById(id).orElseThrow(() -> ApiException.notFound("Không tìm thấy lần nhập"));
        long stored = errors.countByImportJobId(id);
        int shown = (int) Math.min(Math.max(page, 0), Math.max(0, (stored - 1) / ERROR_PAGE_SIZE));
        List<ImportDtos.RecordError> recordErrors = errors
                .findByImportJobIdOrderByLineNoAscIdAsc(id, PageRequest.of(shown, ERROR_PAGE_SIZE)).stream()
                .map(e -> new ImportDtos.RecordError(e.getLineNo(), e.getField(), e.getMessage())).toList();
        return new ImportDtos.ImportDetail(ImportDtos.ImportRow.of(job), recordErrors, shown, ERROR_PAGE_SIZE, stored);
    }

    /**
     * CSV with header code,name,address,lat,lng. Valid rows are added; each invalid row is recorded with its reason.
     * A station code may not repeat in the file or match an existing station, ignoring case (FR-07).
     */
    @Transactional
    public ImportDtos.ImportRow importStations(String fileName, byte[] content, String user) {
        Instant started = clock.instant();
        CsvTable table;
        try {
            table = CsvTable.parse(content);
        } catch (IOException | IllegalArgumentException ex) {
            return ImportDtos.ImportRow.of(record(ImportJob.Kind.STATIONS_CSV, fileName, user, started,
                    ImportJob.Status.FAILED, 0,
                    List.of(new ImportDtos.RecordError(null, null, "Không đọc được file CSV: " + ex.getMessage())),
                    null, null));
        }
        List<ImportDtos.RecordError> problems = new ArrayList<>();
        for (String column : List.of("code", "name", "lat", "lng")) {
            if (!table.has(column)) {
                problems.add(new ImportDtos.RecordError(1, column, "Thiếu cột " + column));
            }
        }
        if (!problems.isEmpty()) {
            return ImportDtos.ImportRow.of(record(ImportJob.Kind.STATIONS_CSV, fileName, user, started,
                    ImportJob.Status.FAILED, table.size(), problems, null, null));
        }
        Set<String> existingCodes = new HashSet<>(stations.findAllCodesLowercase());
        Set<String> fileCodes = new HashSet<>();
        Set<String> seen = new HashSet<>();
        int added = 0;
        for (int row = 0; row < table.size(); row++) {
            int line = CsvTable.lineNumber(row);
            String code = Normalizer.normalize(table.value(row, "code"), Normalizer.Form.NFC);
            String codeKey = code.toLowerCase(Locale.ROOT);
            String name = table.value(row, "name");
            String address = table.value(row, "address");
            Optional<FieldIssue> tooLong = Station.sizeIssue(name, address);
            Double lat = parseDouble(table.value(row, "lat"));
            Double lng = parseDouble(table.value(row, "lng"));
            if (code.isEmpty()) {
                problems.add(new ImportDtos.RecordError(line, "code", "Mã trạm rỗng"));
            } else if (TextLimits.length(code) > 32) {
                problems.add(new ImportDtos.RecordError(line, "code", "Mã trạm tối đa 32 ký tự"));
            } else if (name.isEmpty()) {
                problems.add(new ImportDtos.RecordError(line, "name", "Tên trạm rỗng"));
            } else if (tooLong.isPresent()) {
                problems.add(new ImportDtos.RecordError(line, tooLong.get().field(), tooLong.get().message()));
            } else if (lat == null || lat < -90 || lat > 90) {
                problems.add(new ImportDtos.RecordError(line, "lat", "Vĩ độ không hợp lệ: " + table.value(row, "lat")));
            } else if (lng == null || lng < -180 || lng > 180) {
                problems.add(new ImportDtos.RecordError(line, "lng", "Kinh độ không hợp lệ: " + table.value(row, "lng")));
            } else if (fileCodes.contains(codeKey)) {
                problems.add(new ImportDtos.RecordError(line, "code", "Mã trạm \"" + code + "\" trùng trong file"));
            } else if (existingCodes.contains(codeKey)) {
                problems.add(new ImportDtos.RecordError(line, "code", "Mã trạm \"" + code + "\" đã tồn tại"));
            } else if (!seen.add(name.toLowerCase() + "|" + lat + "|" + lng)) {
                problems.add(new ImportDtos.RecordError(line, null, "Bản ghi trùng trong file"));
            } else {
                stations.save(new Station(code, name, address, lat, lng));
                fileCodes.add(codeKey);
                added++;
            }
        }
        evictStationMarkersAfterCommit();
        ImportJob.Status status = added == 0 && !problems.isEmpty() ? ImportJob.Status.FAILED : ImportJob.Status.SUCCEEDED;
        return ImportDtos.ImportRow.of(record(ImportJob.Kind.STATIONS_CSV, fileName, user, started, status, table.size(),
                problems, null, null));
    }

    private void evictStationMarkersAfterCommit() {
        Runnable clear = () -> {
            var cache = cacheManager.getCache(PlatformConfig.STATION_MARKERS_CACHE);
            if (cache != null) {
                cache.clear();
            }
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    clear.run();
                }
            });
        } else {
            clear.run();
        }
    }

    private static Double parseDouble(String value) {
        try {
            double parsed = Double.parseDouble(value);
            return Double.isFinite(parsed) ? parsed : null;
        } catch (NumberFormatException ex) {
            return null;
        }
    }
}
