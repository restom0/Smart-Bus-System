package db.migration;

import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.GZIPInputStream;

import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVParser;
import org.apache.commons.csv.CSVRecord;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;

/**
 * V6 inserted MCPT stops into legacy routes with {@code on conflict do nothing}: stop numbers the legacy route already
 * had were skipped, but MCPT stops numbered past the legacy route's last stop were appended to it. Those tails belong
 * to a different stop list, so the route jumped from its terminus back across the city (a long straight line on the
 * map). This removes exactly those appended rows: the MCPT row (same route, direction, seq and station) whose seq is
 * past the legacy route's last stop in that direction. Routes that only exist in MCPT are not touched.
 */
public class V7__Drop_mcpt_stops_appended_to_legacy_routes extends BaseJavaMigration {

    @Override
    public void migrate(Context context) throws Exception {
        if (V7__Drop_mcpt_stops_appended_to_legacy_routes.class.getResource("/db/seed-mcpt/route_stops.csv.gz") == null
                || V7__Drop_mcpt_stops_appended_to_legacy_routes.class.getResource("/db/seed/route_stops.csv.gz") == null) {
            return;
        }
        Map<String, Integer> legacyLastSeq = new HashMap<>();
        try (CSVParser csv = open("/db/seed/route_stops.csv.gz")) {
            for (CSVRecord row : csv) {
                legacyLastSeq.merge(key(row), Integer.parseInt(row.get("seq")), Math::max);
            }
        }
        Connection connection = context.getConnection();
        try (CSVParser csv = open("/db/seed-mcpt/route_stops.csv.gz");
                PreparedStatement delete = connection.prepareStatement(
                        "delete from route_stop where route_id = ? and direction = ? and seq = ? and station_id = ?")) {
            int pending = 0;
            for (CSVRecord row : csv) {
                Integer last = legacyLastSeq.get(key(row));
                int seq = Integer.parseInt(row.get("seq"));
                if (last == null || seq <= last) {
                    continue;
                }
                delete.setLong(1, Long.parseLong(row.get("route_external_id")));
                delete.setInt(2, Integer.parseInt(row.get("direction")));
                delete.setInt(3, seq);
                delete.setLong(4, Long.parseLong(row.get("station_external_id")));
                delete.addBatch();
                if (++pending % 1_000 == 0) {
                    delete.executeBatch();
                }
            }
            delete.executeBatch();
        }
    }

    private static String key(CSVRecord row) {
        return row.get("route_external_id") + ":" + row.get("direction");
    }

    private static CSVParser open(String path) throws IOException {
        InputStream stream = V7__Drop_mcpt_stops_appended_to_legacy_routes.class.getResourceAsStream(path);
        if (stream == null) {
            throw new IOException("Missing seed file " + path);
        }
        Reader reader = new InputStreamReader(new GZIPInputStream(stream), StandardCharsets.UTF_8);
        return CSVFormat.DEFAULT.builder().setHeader().setSkipHeaderRecord(true).build().parse(reader);
    }
}
