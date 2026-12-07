package vn.hcmut.smartbus.evaluation;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;

/** Insert and read of the test set rows that carry the raw CSV bytes. */
@Repository
public class TestSetContentStore {

    private final JdbcTemplate jdbc;

    public TestSetContentStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public long insert(NewTestSet set) {
        KeyHolder keys = new GeneratedKeyHolder();
        jdbc.update(connection -> {
            var statement = connection.prepareStatement("""
                    insert into test_set (code, version, source, file_name, row_count, trip_count, route_count,
                        time_from, time_to, columns_csv, is_current, created_by, content)
                    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, false, ?, ?)""", new String[] {"id"});
            statement.setString(1, set.code());
            statement.setInt(2, set.version());
            statement.setString(3, set.source());
            statement.setString(4, set.fileName());
            statement.setInt(5, set.rowCount());
            statement.setInt(6, set.tripCount());
            statement.setInt(7, set.routeCount());
            statement.setTimestamp(8, set.timeFrom() == null ? null : Timestamp.from(set.timeFrom()));
            statement.setTimestamp(9, set.timeTo() == null ? null : Timestamp.from(set.timeTo()));
            statement.setString(10, set.columnsCsv());
            statement.setString(11, set.createdBy());
            statement.setBytes(12, set.content());
            return statement;
        }, keys);
        long id = keys.getKey().longValue();
        List<Object[]> trips = new ArrayList<>();
        set.tripIds().forEach(trip -> trips.add(new Object[] {id, trip}));
        jdbc.batchUpdate("insert into test_set_trip (test_set_id, trip_id) values (?, ?)", trips);
        return id;
    }

    public byte[] content(long testSetId) {
        return jdbc.queryForObject("select content from test_set where id = ?", (rs, row) -> rs.getBytes(1), testSetId);
    }

    /** The partial unique index allows one current row; serialized so concurrent callers never race. */
    public void makeCurrent(long testSetId) {
        jdbc.queryForObject("select 1 from pg_advisory_xact_lock(hashtext('test_set_current'))", Integer.class);
        jdbc.update("update test_set set is_current = false where is_current and id <> ?", testSetId);
        jdbc.update("update test_set set is_current = true where id = ?", testSetId);
    }

    public record NewTestSet(String code, int version, String source, String fileName, int rowCount, int tripCount,
            int routeCount, Instant timeFrom, Instant timeTo, String columnsCsv, String createdBy, byte[] content,
            Collection<String> tripIds) {
    }
}
