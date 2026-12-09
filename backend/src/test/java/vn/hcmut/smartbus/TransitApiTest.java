package vn.hcmut.smartbus;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

import vn.hcmut.smartbus.common.TextNormalizer;
import vn.hcmut.smartbus.support.ApiTestSupport;

/** Bus user lookups on the seeded legacy network (UC-01, UC-02). */
class TransitApiTest extends ApiTestSupport {

    @Test
    void routeSearchIgnoresCaseAndDiacriticsAndCapsAt20() throws Exception {
        JsonNode routes = read(mvc.perform(get("/api/v1/routes").param("q", "ben thanh"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(routes.size()).isBetween(1, 20);
        // Legacy names mix precomposed and combining accents, so compare on the normalised key.
        assertThat(routes.valueStream().map(r -> TextNormalizer.searchKey(r.get("name").asString())))
                .allMatch(name -> name.contains("ben thanh"));
        // Route 01 has stops in both directions ("2 chiều" in the result card).
        assertThat(routes.valueStream().filter(r -> r.get("code").asString().equals("01")).findFirst())
                .hasValueSatisfying(r -> assertThat(r.get("directionCount").asInt()).isEqualTo(2));
    }

    @Test
    void unknownRouteSearchIsEmpty() throws Exception {
        mvc.perform(get("/api/v1/routes").param("q", "khong-co-tuyen-nay"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void stationSearchMatchesUppercaseWithoutAccents() throws Exception {
        JsonNode stations = read(mvc.perform(get("/api/v1/stations").param("q", "CHO LON"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(stations.size()).isBetween(1, 20);
        assertThat(TextNormalizer.searchKey(stations.get(0).get("name").asString())).contains("cho lon");
        // Result cards list the routes passing each station ("Tuyến 01 · 56 · 94").
        assertThat(stations.valueStream().anyMatch(s -> s.get("routeCodes").size() > 0)).isTrue();
    }

    @Test
    void routeDetailHasBothDirectionsWithOrderedStopsAndTimetable() throws Exception {
        JsonNode route = read(mvc.perform(get("/api/v1/routes/1")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        assertThat(route.get("code").asString()).isEqualTo("01");
        JsonNode directions = route.get("directions");
        assertThat(directions.size()).isEqualTo(2);
        JsonNode outbound = directions.get(0);
        assertThat(outbound.get("label").asString()).isEqualTo("Lượt đi");
        assertThat(outbound.get("departures").size()).isGreaterThan(10);
        // wall-clock times from the legacy data, whatever the JVM time zone is
        assertThat(outbound.get("departures").get(0).asString()).isEqualTo("05:00");
        // The hours in the header are the span of the timetable shown below it (both directions), not the
        // route's declared hours, which disagree with the seeded timetable on many legacy routes.
        String last = directions.valueStream()
                .map(d -> d.get("departures").get(d.get("departures").size() - 1).asString())
                .max(String::compareTo).orElseThrow();
        assertThat(route.get("operatingStart").asString()).isEqualTo("05:00");
        assertThat(route.get("operatingEnd").asString()).isEqualTo(last);
        JsonNode found = read(mvc.perform(get("/api/v1/routes").param("q", "01")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        assertThat(found.valueStream().filter(r -> r.get("code").asString().equals("01")).findFirst())
                .hasValueSatisfying(r -> assertThat(r.get("operatingEnd").asString()).isEqualTo(last));
        JsonNode stops = outbound.get("stops");
        for (int i = 1; i < stops.size(); i++) {
            assertThat(stops.get(i).get("seq").asInt()).isGreaterThan(stops.get(i - 1).get("seq").asInt());
            assertThat(stops.get(i).get("distanceM").asDouble()).isGreaterThanOrEqualTo(stops.get(i - 1).get("distanceM").asDouble());
        }
        assertThat(outbound.get("path").asString()).isNotEmpty();
    }

    @Test
    void stationDetailListsRoutesWithDirection() throws Exception {
        JsonNode station = read(mvc.perform(get("/api/v1/stations/8")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        assertThat(station.get("routes").size()).isGreaterThan(0);
        assertThat(station.get("routes").get(0).get("directionLabel").asString()).startsWith("Lượt");
    }

    @Test
    void stationMarkersCoverTheNetwork() throws Exception {
        JsonNode markers = read(mvc.perform(get("/api/v1/stations/markers")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        assertThat(markers.size()).isGreaterThan(4000);
    }
}
