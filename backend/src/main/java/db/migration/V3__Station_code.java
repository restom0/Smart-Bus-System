package db.migration;

import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.Statement;
import java.util.zip.GZIPInputStream;

import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVParser;
import org.apache.commons.csv.CSVRecord;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;

/**
 * FR-07: a station code the Admin enters and edits and that never repeats, ignoring case. Seeded stations take
 * their official MCPT code from db/seed/station_codes.csv.gz (tools/seed/station_codes.py); every other station keeps
 * its id, which the Admin list showed as the code until now.
 */
public class V3__Station_code extends BaseJavaMigration {

    private static final int BATCH = 1_000;

    @Override
    public void migrate(Context context) throws Exception {
        Connection connection = context.getConnection();
        try (Statement statement = connection.createStatement()) {
            statement.execute("alter table station add column code varchar(32)");
        }
        try (CSVParser csv = open("station_codes");
                PreparedStatement update = connection.prepareStatement(
                        "update station set code = ? where external_id = ?")) {
            int pending = 0;
            for (CSVRecord row : csv) {
                update.setString(1, row.get("code"));
                update.setLong(2, Long.parseLong(row.get("external_id")));
                update.addBatch();
                if (++pending % BATCH == 0) {
                    update.executeBatch();
                }
            }
            update.executeBatch();
        }
        try (Statement statement = connection.createStatement()) {
            statement.execute("update station set code = id::text where code is null");
            statement.execute("alter table station alter column code set not null");
            statement.execute("create unique index station_code_key on station (lower(code))");
        }
    }

    private CSVParser open(String name) throws IOException {
        InputStream raw = V3__Station_code.class.getResourceAsStream("/db/seed/" + name + ".csv.gz");
        if (raw == null) {
            throw new IllegalStateException("Missing seed file db/seed/" + name + ".csv.gz");
        }
        Reader reader = new InputStreamReader(new GZIPInputStream(raw), StandardCharsets.UTF_8);
        return CSVParser.parse(reader, CSVFormat.DEFAULT.builder().setHeader().setSkipHeaderRecord(true).get());
    }
}
