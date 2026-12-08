package db.migration;

import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Types;
import java.time.LocalTime;
import java.util.zip.GZIPInputStream;

import org.apache.commons.csv.CSVFormat;
import org.apache.commons.csv.CSVParser;
import org.apache.commons.csv.CSVRecord;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;

import vn.hcmut.smartbus.common.TextNormalizer;

/**
 * P1-3: Upserts the full 195-route HCMC MCPT network (including the 10 new 2025 Metro Line 1 feeder routes and
 * updated station/stop geometries) from {@code db/seed-mcpt/*.csv.gz}, keeping all legacy V2 IDs intact.
 */
public class V6__Upsert_mcpt_routes_stations extends BaseJavaMigration {

    private static final int OPERATOR_MAX = 255;

    private static final int BATCH = 1_000;

    @Override
    public void migrate(Context context) throws Exception {
        Connection connection = context.getConnection();
        if (V6__Upsert_mcpt_routes_stations.class.getResource("/db/seed-mcpt/routes.csv.gz") == null) {
            return;
        }
        int stations = upsertStations(connection);
        int routes = upsertRoutes(connection);
        int stops = upsertRouteStops(connection);
        int departures = upsertSchedules(connection);
        int vehicles = upsertVehicles(connection);
        try (Statement statement = connection.createStatement()) {
            statement.execute(
                    "select setval(pg_get_serial_sequence('station', 'id'), coalesce((select max(id) from station), 1))");
            statement.execute(
                    "select setval(pg_get_serial_sequence('route', 'id'), coalesce((select max(id) from route), 1))");
        }
        try (PreparedStatement insert = connection.prepareStatement("""
                insert into import_job (kind, source, started_at, finished_at, received_count, error_count, status, created_by)
                values ('LEGACY_SEED', 'data/seed-mcpt (195 HCMC MCPT routes + Metro Line 1 feeders)', now(), now(), ?, 0, 'SUCCEEDED', 'system')""")) {
            insert.setInt(1, stations + routes + stops + departures + vehicles);
            insert.executeUpdate();
        }
    }

    private int upsertStations(Connection connection) throws IOException, SQLException {
        String sql = """
                insert into station (id, external_id, name, address, lat, lng, search_key, code)
                values (?, ?, ?, ?, ?, ?, ?, ?)
                on conflict (id) do update set
                    name = excluded.name,
                    address = coalesce(excluded.address, station.address),
                    lat = excluded.lat,
                    lng = excluded.lng,
                    search_key = excluded.search_key,
                    updated_at = now()""";
        int count = 0;
        try (CSVParser csv = open("stations"); PreparedStatement ps = connection.prepareStatement(sql)) {
            for (CSVRecord row : csv) {
                long id = Long.parseLong(row.get("external_id"));
                String name = row.get("name");
                String address = row.get("address");
                ps.setLong(1, id);
                ps.setLong(2, id);
                ps.setString(3, name);
                ps.setString(4, address.isEmpty() ? null : address);
                ps.setDouble(5, Double.parseDouble(row.get("lat")));
                ps.setDouble(6, Double.parseDouble(row.get("lng")));
                ps.setString(7, TextNormalizer.searchKey(name + " " + address));
                // V3 made code NOT NULL; a station new to this seed has no MCPT code, so it keeps its id (V3 rule).
                // Existing stations keep their code: the upsert does not touch it.
                ps.setString(8, Long.toString(id));
                count = add(ps, count);
            }
            ps.executeBatch();
        }
        return count;
    }

    private int upsertRoutes(Connection connection) throws IOException, SQLException {
        // Skip rows whose code collides with a different existing route id to respect unique(code).
        String sql = """
                insert into route (id, external_id, code, name, search_key, route_type, operator_name, ticket_price,
                    distance_m, trip_minutes, headway, operating_start, operating_end, color)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                on conflict do nothing""";
        int count = 0;
        try (CSVParser csv = open("routes"); PreparedStatement ps = connection.prepareStatement(sql)) {
            for (CSVRecord row : csv) {
                long id = Long.parseLong(row.get("external_id"));
                String code = row.get("code");
                String name = row.get("name");
                ps.setLong(1, id);
                ps.setLong(2, id);
                ps.setString(3, code);
                ps.setString(4, name);
                ps.setString(5, TextNormalizer.searchKey(code + " " + name));
                setText(ps, 6, row.get("route_type"));
                setText(ps, 7, fitOperator(row.get("operator")));
                setInt(ps, 8, row.get("ticket_price"));
                setInt(ps, 9, row.get("distance_m"));
                setText(ps, 10, row.get("trip_minutes"));
                setText(ps, 11, row.get("headway"));
                setTime(ps, 12, row.get("operating_start"));
                setTime(ps, 13, row.get("operating_end"));
                setText(ps, 14, row.get("color"));
                count = add(ps, count);
            }
            ps.executeBatch();
        }
        return count;
    }

    /**
     * route.operator_name is varchar(255), the same limit the Admin form enforces. One MCPT route (62-9) lists six
     * operators with phone numbers (278 chars): drop the phone numbers first so every operator name stays, and
     * only cut the text if it is still too long.
     */
    static String fitOperator(String operator) {
        if (operator == null || operator.length() <= OPERATOR_MAX) {
            return operator;
        }
        String withoutPhones = operator.replaceAll(",?\\s*ĐT:\\s*[0-9().\\s-]+", " ").replaceAll("\\s{2,}", " ").trim();
        return withoutPhones.length() <= OPERATOR_MAX ? withoutPhones : withoutPhones.substring(0, OPERATOR_MAX).trim();
    }

    private int upsertRouteStops(Connection connection) throws IOException, SQLException {
        String sql = """
                insert into route_stop (route_id, direction, seq, station_id, distance_m, path_from_prev)
                select ?, ?, ?, ?, ?, ?
                where exists (select 1 from route where id = ?)
                  and exists (select 1 from station where id = ?)
                on conflict do nothing""";
        int count = 0;
        try (CSVParser csv = open("route_stops"); PreparedStatement ps = connection.prepareStatement(sql)) {
            for (CSVRecord row : csv) {
                long routeId = Long.parseLong(row.get("route_external_id"));
                long stationId = Long.parseLong(row.get("station_external_id"));
                ps.setLong(1, routeId);
                ps.setInt(2, Integer.parseInt(row.get("direction")));
                ps.setInt(3, Integer.parseInt(row.get("seq")));
                ps.setLong(4, stationId);
                ps.setDouble(5, Double.parseDouble(row.get("distance_m")));
                ps.setString(6, row.get("path"));
                ps.setLong(7, routeId);
                ps.setLong(8, stationId);
                count = add(ps, count);
            }
            ps.executeBatch();
        }
        return count;
    }

    private int upsertSchedules(Connection connection) throws IOException, SQLException {
        String sql = """
                insert into route_schedule (route_id, direction, departure_time)
                select ?, ?, ?
                where exists (select 1 from route where id = ?)
                on conflict do nothing""";
        int count = 0;
        try (CSVParser csv = open("schedules"); PreparedStatement ps = connection.prepareStatement(sql)) {
            for (CSVRecord row : csv) {
                long routeId = Long.parseLong(row.get("route_external_id"));
                ps.setLong(1, routeId);
                ps.setInt(2, Integer.parseInt(row.get("direction")));
                ps.setObject(3, LocalTime.parse(row.get("departure")));
                ps.setLong(4, routeId);
                count = add(ps, count);
            }
            ps.executeBatch();
        }
        return count;
    }

    private int upsertVehicles(Connection connection) throws IOException, SQLException {
        String sql = """
                insert into vehicle (plate, route_id)
                select ?, ?
                where exists (select 1 from route where id = ?)
                on conflict (plate) do nothing""";
        int count = 0;
        try (CSVParser csv = open("vehicles"); PreparedStatement ps = connection.prepareStatement(sql)) {
            for (CSVRecord row : csv) {
                long routeId = Long.parseLong(row.get("route_external_id"));
                ps.setString(1, row.get("plate"));
                ps.setLong(2, routeId);
                ps.setLong(3, routeId);
                count = add(ps, count);
            }
            ps.executeBatch();
        }
        return count;
    }

    private static int add(PreparedStatement ps, int count) throws SQLException {
        ps.addBatch();
        if ((count + 1) % BATCH == 0) {
            ps.executeBatch();
        }
        return count + 1;
    }

    private static CSVParser open(String name) throws IOException {
        String path = "/db/seed-mcpt/" + name + ".csv.gz";
        InputStream stream = V6__Upsert_mcpt_routes_stations.class.getResourceAsStream(path);
        if (stream == null) {
            throw new IOException("Missing MCPT seed file " + path);
        }
        Reader reader = new InputStreamReader(new GZIPInputStream(stream), StandardCharsets.UTF_8);
        return CSVFormat.DEFAULT.builder().setHeader().setSkipHeaderRecord(true).build().parse(reader);
    }

    private static void setText(PreparedStatement ps, int index, String value) throws SQLException {
        if (value == null || value.isEmpty()) {
            ps.setNull(index, Types.VARCHAR);
        } else {
            ps.setString(index, value);
        }
    }

    private static void setInt(PreparedStatement ps, int index, String value) throws SQLException {
        if (value == null || value.isEmpty()) {
            ps.setNull(index, Types.INTEGER);
        } else {
            ps.setInt(index, Integer.parseInt(value));
        }
    }

    private static void setTime(PreparedStatement ps, int index, String value) throws SQLException {
        if (value == null || value.isEmpty()) {
            ps.setNull(index, Types.TIME);
        } else {
            ps.setObject(index, LocalTime.parse(value));
        }
    }
}
