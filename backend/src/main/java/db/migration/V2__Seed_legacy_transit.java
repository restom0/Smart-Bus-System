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
 * Loads the network of the legacy smart-bus-system project (routes, stations, stop order per direction with road
 * geometry, timetables, vehicles) from db/seed/*.csv.gz, produced by tools/seed/generate_seed.py. Ids keep the
 * legacy route and station ids so data from the old project still lines up.
 */
public class V2__Seed_legacy_transit extends BaseJavaMigration {

    private static final int BATCH = 1_000;

    @Override
    public void migrate(Context context) throws Exception {
        Connection connection = context.getConnection();
        int stations = loadStations(connection);
        int routes = loadRoutes(connection);
        int stops = loadRouteStops(connection);
        int departures = loadSchedules(connection);
        int vehicles = loadVehicles(connection);
        try (Statement statement = connection.createStatement()) {
            statement.execute("select setval(pg_get_serial_sequence('station', 'id'), coalesce((select max(id) from station), 1))");
            statement.execute("select setval(pg_get_serial_sequence('route', 'id'), coalesce((select max(id) from route), 1))");
        }
        try (PreparedStatement insert = connection.prepareStatement("""
                insert into import_job (kind, source, started_at, finished_at, received_count, error_count, status, created_by)
                values ('LEGACY_SEED', 'smart-bus-system/process_data (data.json, bus.json)', now(), now(), ?, 0, 'SUCCEEDED', 'system')""")) {
            insert.setInt(1, stations + routes + stops + departures + vehicles);
            insert.executeUpdate();
        }
    }

    private int loadStations(Connection connection) throws IOException, SQLException {
        String sql = "insert into station (id, external_id, name, address, lat, lng, search_key) values (?, ?, ?, ?, ?, ?, ?)";
        int count = 0;
        try (CSVParser csv = open("stations"); PreparedStatement insert = connection.prepareStatement(sql)) {
            for (CSVRecord row : csv) {
                long id = Long.parseLong(row.get("external_id"));
                String name = row.get("name");
                String address = row.get("address");
                insert.setLong(1, id);
                insert.setLong(2, id);
                insert.setString(3, name);
                insert.setString(4, address.isEmpty() ? null : address);
                insert.setDouble(5, Double.parseDouble(row.get("lat")));
                insert.setDouble(6, Double.parseDouble(row.get("lng")));
                insert.setString(7, TextNormalizer.searchKey(name + " " + address));
                count = add(insert, count);
            }
            insert.executeBatch();
        }
        return count;
    }

    private int loadRoutes(Connection connection) throws IOException, SQLException {
        String sql = """
                insert into route (id, external_id, code, name, search_key, route_type, operator_name, ticket_price,
                    distance_m, trip_minutes, headway, operating_start, operating_end, color)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""";
        int count = 0;
        try (CSVParser csv = open("routes"); PreparedStatement insert = connection.prepareStatement(sql)) {
            for (CSVRecord row : csv) {
                long id = Long.parseLong(row.get("external_id"));
                String code = row.get("code");
                String name = row.get("name");
                insert.setLong(1, id);
                insert.setLong(2, id);
                insert.setString(3, code);
                insert.setString(4, name);
                insert.setString(5, TextNormalizer.searchKey(code + " " + name));
                setText(insert, 6, row.get("route_type"));
                setText(insert, 7, row.get("operator"));
                setInt(insert, 8, row.get("ticket_price"));
                setInt(insert, 9, row.get("distance_m"));
                setText(insert, 10, row.get("trip_minutes"));
                setText(insert, 11, row.get("headway"));
                setTime(insert, 12, row.get("operating_start"));
                setTime(insert, 13, row.get("operating_end"));
                setText(insert, 14, row.get("color"));
                count = add(insert, count);
            }
            insert.executeBatch();
        }
        return count;
    }

    private int loadRouteStops(Connection connection) throws IOException, SQLException {
        String sql = """
                insert into route_stop (route_id, direction, seq, station_id, distance_m, path_from_prev)
                values (?, ?, ?, ?, ?, ?)""";
        int count = 0;
        try (CSVParser csv = open("route_stops"); PreparedStatement insert = connection.prepareStatement(sql)) {
            for (CSVRecord row : csv) {
                insert.setLong(1, Long.parseLong(row.get("route_external_id")));
                insert.setInt(2, Integer.parseInt(row.get("direction")));
                insert.setInt(3, Integer.parseInt(row.get("seq")));
                insert.setLong(4, Long.parseLong(row.get("station_external_id")));
                insert.setDouble(5, Double.parseDouble(row.get("distance_m")));
                insert.setString(6, row.get("path"));
                count = add(insert, count);
            }
            insert.executeBatch();
        }
        return count;
    }

    private int loadSchedules(Connection connection) throws IOException, SQLException {
        String sql = "insert into route_schedule (route_id, direction, departure_time) values (?, ?, ?) on conflict do nothing";
        int count = 0;
        try (CSVParser csv = open("schedules"); PreparedStatement insert = connection.prepareStatement(sql)) {
            for (CSVRecord row : csv) {
                insert.setLong(1, Long.parseLong(row.get("route_external_id")));
                insert.setInt(2, Integer.parseInt(row.get("direction")));
                insert.setObject(3, LocalTime.parse(row.get("departure")));
                count = add(insert, count);
            }
            insert.executeBatch();
        }
        return count;
    }

    private int loadVehicles(Connection connection) throws IOException, SQLException {
        String sql = "insert into vehicle (plate, route_id) values (?, ?) on conflict (plate) do nothing";
        int count = 0;
        try (CSVParser csv = open("vehicles"); PreparedStatement insert = connection.prepareStatement(sql)) {
            for (CSVRecord row : csv) {
                insert.setString(1, row.get("plate"));
                insert.setLong(2, Long.parseLong(row.get("route_external_id")));
                count = add(insert, count);
            }
            insert.executeBatch();
        }
        return count;
    }

    private static int add(PreparedStatement insert, int count) throws SQLException {
        insert.addBatch();
        if ((count + 1) % BATCH == 0) {
            insert.executeBatch();
        }
        return count + 1;
    }

    private CSVParser open(String name) throws IOException {
        InputStream raw = V2__Seed_legacy_transit.class.getResourceAsStream("/db/seed/" + name + ".csv.gz");
        if (raw == null) {
            throw new IllegalStateException("Missing seed file db/seed/" + name + ".csv.gz");
        }
        Reader reader = new InputStreamReader(new GZIPInputStream(raw), StandardCharsets.UTF_8);
        return CSVParser.parse(reader, CSVFormat.DEFAULT.builder().setHeader().setSkipHeaderRecord(true).get());
    }

    private static void setText(PreparedStatement statement, int index, String value) throws SQLException {
        if (value == null || value.isBlank()) {
            statement.setNull(index, Types.VARCHAR);
        } else {
            statement.setString(index, value);
        }
    }

    private static void setInt(PreparedStatement statement, int index, String value) throws SQLException {
        if (value == null || value.isBlank()) {
            statement.setNull(index, Types.INTEGER);
        } else {
            statement.setInt(index, (int) Math.round(Double.parseDouble(value)));
        }
    }

    private static void setTime(PreparedStatement statement, int index, String value) throws SQLException {
        if (value == null || value.isBlank()) {
            statement.setNull(index, Types.TIME);
        } else {
            statement.setObject(index, LocalTime.parse(value));
        }
    }
}
