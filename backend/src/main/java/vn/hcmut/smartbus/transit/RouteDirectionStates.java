package vn.hcmut.smartbus.transit;

import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Whether each direction's stop list and timetable are in use (table {@code route_direction_state}). A direction
 * without a row has both in use.
 */
@Component
public class RouteDirectionStates {

    /** What can be stopped on one direction. */
    public enum Part {
        STOPS("stops_active"), SCHEDULE("schedule_active");

        private final String column;

        Part(String column) {
            this.column = column;
        }
    }

    public record State(boolean stopsActive, boolean scheduleActive) {
        public static final State IN_USE = new State(true, true);
    }

    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate named;

    public RouteDirectionStates(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
        this.named = new NamedParameterJdbcTemplate(jdbc);
    }

    public static String key(long routeId, int direction) {
        return routeId + ":" + direction;
    }

    /** States keyed by {@link #key(long, int)}; directions without a row are absent (both in use). */
    public Map<String, State> forRoutes(Collection<Long> routeIds) {
        Map<String, State> result = new HashMap<>();
        if (routeIds.isEmpty()) {
            return result;
        }
        named.query("select route_id, direction, stops_active, schedule_active from route_direction_state "
                + "where route_id in (:ids)", new MapSqlParameterSource("ids", routeIds),
                rs -> {
                    result.put(key(rs.getLong("route_id"), rs.getInt("direction")),
                            new State(rs.getBoolean("stops_active"), rs.getBoolean("schedule_active")));
                });
        return result;
    }

    public State of(long routeId, int direction) {
        return forRoutes(List.of(routeId)).getOrDefault(key(routeId, direction), State.IN_USE);
    }

    public void set(long routeId, int direction, Part part, boolean active) {
        jdbc.update("insert into route_direction_state (route_id, direction, " + part.column + ", updated_at) "
                + "values (?, ?, ?, now()) on conflict (route_id, direction) do update set " + part.column
                + " = excluded." + part.column + ", updated_at = now()", routeId, direction, active);
    }
}
