package vn.hcmut.smartbus;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import tools.jackson.databind.JsonNode;

import vn.hcmut.smartbus.common.geo.GeoMath;
import vn.hcmut.smartbus.support.ApiTestSupport;
import vn.hcmut.smartbus.vehicle.VehiclePosition;
import vn.hcmut.smartbus.vehicle.VehiclePositionStore;

/** UC-04, UC-05, UC-10 and the role rules of FR-13. */
class AdminApiTest extends ApiTestSupport {

    private static final AtomicInteger STATION_CODES = new AtomicInteger();

    @Autowired
    VehiclePositionStore positions;

    @Test
    void anonymousCallerIsAskedToSignIn() throws Exception {
        mvc.perform(get("/api/v1/admin/routes"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHENTICATED"));
    }

    @Test
    void wrongPasswordIsRejected() throws Exception {
        mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"admin\",\"password\":\"nope\"}"))
                .andExpect(status().isUnauthorized());
    }

    /** AC-21, AC-24: the Data Scientist cannot activate models or manage test sets. */
    @Test
    void dataScientistGetsNoPermissionOnAdminActions() throws Exception {
        String token = scientistToken();
        mvc.perform(post("/api/v1/admin/models/1/activate").header("Authorization", token))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value("Không có quyền thực hiện"));
        mvc.perform(post("/api/v1/admin/test-sets/1/current").header("Authorization", token))
                .andExpect(status().isForbidden());
        // AC-24: importing a test set (multipart upload) is refused as well
        mvc.perform(multipart("/api/v1/admin/test-sets")
                        .file(new MockMultipartFile("file", "test.csv", "text/csv", "trip_id\n".getBytes(StandardCharsets.UTF_8)))
                        .param("code", "ds-attempt").param("version", "1").param("source", "Data Scientist")
                        .header("Authorization", token))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value("Không có quyền thực hiện"));
    }

    @Test
    void meReturnsTheRole() throws Exception {
        mvc.perform(get("/api/v1/auth/me").header("Authorization", adminToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("ADMIN"));
    }

    /** AC-11: a duplicate route code is not saved and the error names the field. */
    @Test
    void duplicateRouteCodeIsRejected() throws Exception {
        String body = """
                {"code":"01","name":"Tuyến thử","outbound":[{"seq":1,"stationId":1},{"seq":2,"stationId":2}]}""";
        String response = mvc.perform(post("/api/v1/admin/routes").header("Authorization", adminToken())
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isUnprocessableContent())
                .andReturn().getResponse().getContentAsString();
        JsonNode errors = read(response).get("errors");
        assertThat(errors.valueStream().map(e -> e.get("field").asString())).contains("code");
    }

    @Test
    void stopOrderMustBeContiguousFromOne() throws Exception {
        String body = """
                {"code":"T-GAP","name":"Tuyến thử","outbound":[{"seq":1,"stationId":1},{"seq":3,"stationId":2}]}""";
        mvc.perform(post("/api/v1/admin/routes").header("Authorization", adminToken())
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.errors[0].field").value("outbound[1].seq"));
    }

    @Test
    void validRouteIsCreatedAndEditable() throws Exception {
        String token = adminToken();
        String body = """
                {"code":"T99","name":"Tuyến kiểm thử","operatingStart":"05:00","operatingEnd":"21:00",
                 "outbound":[{"seq":1,"stationId":1},{"seq":2,"stationId":2},{"seq":3,"stationId":3}],
                 "inbound":[{"seq":1,"stationId":3},{"seq":2,"stationId":1}],
                 "outboundDepartures":["05:00","05:30"],"inboundDepartures":["06:00"]}""";
        long id = read(mvc.perform(post("/api/v1/admin/routes").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asLong();
        mvc.perform(get("/api/v1/routes/" + id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.directions[0].stops.length()").value(3))
                .andExpect(jsonPath("$.directions[0].departures[1]").value("05:30"));
        mvc.perform(put("/api/v1/admin/routes/" + id).header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(body.replace("Tuyến kiểm thử", "Tuyến đã sửa")))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/admin/routes/" + id).header("Authorization", token))
                .andExpect(jsonPath("$.name").value("Tuyến đã sửa"));
        // Per-direction rows of the "Lộ trình theo chiều" and "Lịch chạy" tabs.
        mvc.perform(get("/api/v1/admin/routes").param("q", "T99").header("Authorization", token))
                .andExpect(jsonPath("$[0].directions[0].stopCount").value(3))
                .andExpect(jsonPath("$[0].directions[0].departureCount").value(2))
                .andExpect(jsonPath("$[0].directions[0].firstDeparture").value("05:00"))
                .andExpect(jsonPath("$[0].directions[0].lastDeparture").value("05:30"))
                .andExpect(jsonPath("$[0].directions[0].headwayMinutes").value(30))
                .andExpect(jsonPath("$[0].directions[1].stopCount").value(2))
                .andExpect(jsonPath("$[0].directions[1].headwayMinutes").doesNotExist());
    }

    /** Figma UC-04 "Thêm tuyến": the route is saved first, stops and schedules come later. */
    @Test
    void routeWithoutStopsIsSavedButSingleStopDirectionIsNot() throws Exception {
        String token = adminToken();
        mvc.perform(post("/api/v1/admin/routes").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"T-EMPTY\",\"name\":\"Tuyến chưa có lộ trình\"}"))
                .andExpect(status().isCreated());
        mvc.perform(post("/api/v1/admin/routes").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"T-ONE\",\"name\":\"Tuyến một trạm\",\"inbound\":[{\"seq\":1,\"stationId\":1}]}"))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.errors[0].field").value("inbound"));
    }

    /** AC-12: a deactivated station disappears for bus users but the record stays. */
    @Test
    void deactivatedStationIsHiddenButKept() throws Exception {
        String token = adminToken();
        long id = read(mvc.perform(post("/api/v1/admin/stations").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"AT-AC12\",\"name\":\"Trạm Kiểm Thử Ngừng\",\"lat\":10.77,\"lng\":106.69}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asLong();
        // AC-12 precondition: the station belongs to the stop order of a route
        long route = createRoute(token, "REG-AC12", id, createStation(token, "Trạm Kiểm Thử Kế Tiếp", 10.78, 106.70));
        mvc.perform(get("/api/v1/stations").param("q", "tram kiem thu ngung")).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(post("/api/v1/admin/stations/" + id + "/deactivate").header("Authorization", token))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/stations").param("q", "tram kiem thu ngung")).andExpect(jsonPath("$.length()").value(0));
        mvc.perform(get("/api/v1/stations/" + id)).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/admin/stations").param("q", "tram kiem thu ngung").header("Authorization", token))
                .andExpect(jsonPath("$[0].status").value("INACTIVE"));
        mvc.perform(get("/api/v1/admin/routes/" + route).header("Authorization", token))
                .andExpect(jsonPath("$.outbound[0].stationId").value(id))
                .andExpect(jsonPath("$.outbound[0].active").value(false));
    }

    /** UC-04 3a: before deactivating, the Admin sees every route direction and position using the station. */
    @Test
    void stationReferencesListRouteDirectionAndPosition() throws Exception {
        String token = adminToken();
        long stationId = read(mvc.perform(post("/api/v1/admin/stations").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"AT-REF\",\"name\":\"Trạm Tham Chiếu\",\"lat\":10.78,\"lng\":106.70}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asLong();
        String route = """
                {"code":"T-REF","name":"Tuyến tham chiếu",
                 "outbound":[{"seq":1,"stationId":1},{"seq":2,"stationId":%d}]}""".formatted(stationId);
        mvc.perform(post("/api/v1/admin/routes").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(route))
                .andExpect(status().isCreated());
        mvc.perform(get("/api/v1/admin/stations/" + stationId + "/references").header("Authorization", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.routes.length()").value(1))
                .andExpect(jsonPath("$.routes[0].code").value("T-REF"))
                .andExpect(jsonPath("$.routes[0].directionLabel").value("Lượt đi"))
                .andExpect(jsonPath("$.routes[0].seq").value(2));
        // the Admin station list shows the same routes ("Tuyến đi qua") next to the coordinates
        mvc.perform(get("/api/v1/admin/stations").param("q", "tram tham chieu").header("Authorization", token))
                .andExpect(jsonPath("$[0].routeCodes.length()").value(1))
                .andExpect(jsonPath("$[0].routeCodes[0]").value("T-REF"))
                .andExpect(jsonPath("$[0].lat").value(10.78))
                .andExpect(jsonPath("$[0].lng").value(106.70));
    }

    /** Route codes of a seeded station come back in route order: numbers by value, then the others. */
    @Test
    void stationListOrdersRouteCodes() throws Exception {
        String response = mvc.perform(get("/api/v1/admin/stations").param("q", "ben thanh")
                        .header("Authorization", adminToken()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        JsonNode busiest = null;
        for (JsonNode station : read(response)) {
            if (busiest == null || station.get("routeCodes").size() > busiest.get("routeCodes").size()) {
                busiest = station;
            }
        }
        assertThat(busiest).isNotNull();
        List<String> codes = busiest.get("routeCodes").valueStream().map(JsonNode::asString).toList();
        assertThat(codes).hasSizeGreaterThan(1).doesNotHaveDuplicates();
        List<Integer> numeric = codes.stream().filter(code -> code.matches("\\d+")).map(Integer::valueOf).toList();
        assertThat(numeric).isSorted();
        assertThat(codes.subList(0, numeric.size())).allMatch(code -> code.matches("\\d+"));
    }

    /** AC-13: every rejected row is listed with its reason. */
    @Test
    void stationImportRecordsEachBadRow() throws Exception {
        String csv = """
                code,name,address,lat,lng
                IMP-1,Trạm nhập 1,Quận 1,10.78,106.70
                IMP-2,,Quận 1,10.78,106.70
                IMP-3,Trạm nhập 3,Quận 3,abc,106.70
                IMP-4,Trạm nhập 4,Quận 5,10.75,999
                """;
        String token = adminToken();
        JsonNode job = read(mvc.perform(multipart("/api/v1/admin/imports/stations")
                        .file(new MockMultipartFile("file", "stations.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8)))
                        .header("Authorization", token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(job.get("errorCount").asInt()).isEqualTo(3);
        assertThat(job.get("status").asString()).isEqualTo("SUCCEEDED");
        mvc.perform(get("/api/v1/admin/imports/" + job.get("id").asLong()).header("Authorization", token))
                .andExpect(jsonPath("$.errors.length()").value(3))
                .andExpect(jsonPath("$.errors[0].lineNo").value(3));
    }

    /** FR-07: the station code is required and unique ignoring case; seeded stations carry their MCPT code. */
    @Test
    void stationCodeIsRequiredAndUnique() throws Exception {
        String token = adminToken();
        mvc.perform(post("/api/v1/admin/stations").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Trạm thiếu mã\",\"lat\":10.77,\"lng\":106.69}"))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.errors[0].field").value("code"))
                .andExpect(jsonPath("$.errors[0].message").value("Nhập mã trạm"));
        long first = read(mvc.perform(saveStation(token, null, "FR07-A", "Trạm mã A")).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString()).get("id").asLong();
        mvc.perform(saveStation(token, null, "fr07-a", "Trạm mã trùng"))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.errors[0].field").value("code"))
                .andExpect(jsonPath("$.errors[0].message").value("Mã trạm \"fr07-a\" đã tồn tại"));
        // keeping its own code is no duplicate; taking the code of another station is
        mvc.perform(saveStation(token, first, "FR07-A", "Trạm mã A đã sửa")).andExpect(status().isOk());
        long second = read(mvc.perform(saveStation(token, null, "FR07-B", "Trạm mã B")).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString()).get("id").asLong();
        mvc.perform(saveStation(token, second, "Fr07-A", "Trạm mã B")).andExpect(status().isUnprocessableContent());
        mvc.perform(get("/api/v1/admin/stations").param("q", "fr07-").header("Authorization", token))
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[?(@.id == " + first + ")].code").value("FR07-A"));
        // a seeded station shows its official MCPT code and the Admin finds it by that code
        mvc.perform(get("/api/v1/admin/stations").param("q", "q6 095").header("Authorization", token))
                .andExpect(jsonPath("$[?(@.id == 1)].code").value("Q6 095"));
    }

    /** FR-07 in the station import: a code in use, repeated in the file or missing is rejected on its line. */
    @Test
    void stationImportChecksCodes() throws Exception {
        String token = adminToken();
        JsonNode job = importStations(token, """
                code,name,address,lat,lng
                Q6 095,Trạm mã đã có,,10.75,106.65
                IMP-CODE,Trạm mã mới,,10.76,106.66
                imp-code,Trạm mã lặp,,10.77,106.67
                ,Trạm không mã,,10.78,106.68
                """);
        assertThat(job.get("errorCount").asInt()).isEqualTo(3);
        mvc.perform(get("/api/v1/admin/imports/" + job.get("id").asLong()).header("Authorization", token))
                .andExpect(jsonPath("$.errors[0].message").value("Mã trạm \"Q6 095\" đã tồn tại"))
                .andExpect(jsonPath("$.errors[1].message").value("Mã trạm \"imp-code\" trùng trong file"))
                .andExpect(jsonPath("$.errors[2].message").value("Mã trạm rỗng"));
        JsonNode withoutCodes = importStations(token, "name,address,lat,lng\nTrạm cũ,,10.7,106.7\n");
        assertThat(withoutCodes.get("status").asString()).isEqualTo("FAILED");
    }

    /** FR-08: every rejected record is stored and the Admin pages through all of them. */
    @Test
    void importDetailPagesThroughEveryError() throws Exception {
        String token = adminToken();
        StringBuilder csv = new StringBuilder("code,name,address,lat,lng\n");
        for (int i = 0; i < 450; i++) {
            csv.append(",Trạm thiếu mã ").append(i).append(",,10.7,106.7\n");
        }
        JsonNode job = importStations(token, csv.toString());
        assertThat(job.get("errorCount").asInt()).isEqualTo(450);
        String detail = "/api/v1/admin/imports/" + job.get("id").asLong();
        mvc.perform(get(detail).header("Authorization", token))
                .andExpect(jsonPath("$.storedErrors").value(450))
                .andExpect(jsonPath("$.pageSize").value(200))
                .andExpect(jsonPath("$.errors.length()").value(200))
                .andExpect(jsonPath("$.errors[0].lineNo").value(2));
        mvc.perform(get(detail).param("page", "2").header("Authorization", token))
                .andExpect(jsonPath("$.page").value(2))
                .andExpect(jsonPath("$.errors.length()").value(50))
                .andExpect(jsonPath("$.errors[49].lineNo").value(451));
        mvc.perform(get(detail).param("page", "9").header("Authorization", token))
                .andExpect(jsonPath("$.page").value(2));
    }

    /**
     * UC-04 postcondition, F3 of the 13/10 review: every route through an edited station shows the new name at once;
     * a moved station takes its neighbouring segments along and later stops shift by the same change in length.
     */
    @Test
    void editedStationShowsUpInItsRoutesAtOnce() throws Exception {
        String token = adminToken();
        long first = createStation(token, "Trạm sửa tên A", 10.7700, 106.6900);
        long middle = createStation(token, "Trạm sửa tên cũ", 10.7800, 106.7000);
        long last = createStation(token, "Trạm sửa tên C", 10.7900, 106.7100);
        long route = createRoute(token, "REG-EDIT", first, middle, last);
        outboundStops(route); // the route geometry is now cached

        mvc.perform(put("/api/v1/admin/stations/" + middle).header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"AT-EDITED\",\"name\":\"Trạm sửa tên mới\",\"lat\":10.7850,\"lng\":106.7050}"))
                .andExpect(status().isOk());

        JsonNode stops = outboundStops(route);
        assertThat(stops.get(1).get("name").asString()).isEqualTo("Trạm sửa tên mới");
        assertThat(stops.get(1).get("lat").asDouble()).isEqualTo(10.785);
        double toMiddle = GeoMath.haversineM(10.77, 106.69, 10.785, 106.705);
        double toLast = GeoMath.haversineM(10.785, 106.705, 10.79, 106.71);
        assertThat(stops.get(1).get("distanceM").asDouble()).isCloseTo(toMiddle, within(1.0));
        assertThat(stops.get(2).get("distanceM").asDouble()).isCloseTo(toMiddle + toLast, within(1.0));
    }

    /** F5 of the 13/10 review: a vehicle on a route that is no longer in use gets no prediction, even by a saved link. */
    @Test
    void vehicleOnDeactivatedRouteGetsNoPrediction() throws Exception {
        String token = adminToken();
        long from = createStation(token, "Trạm tuyến ngừng A", 10.7700, 106.6900);
        long to = createStation(token, "Trạm tuyến ngừng B", 10.7800, 106.7000);
        long route = createRoute(token, "REG-STOPPED", from, to);
        positions.save(new VehiclePosition("REG-STOPPED-1", route, 0, 10.77, 106.69, 18, null, Instant.now(), 0));
        mvc.perform(post("/api/v1/admin/routes/" + route + "/deactivate").header("Authorization", token))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/vehicles/REG-STOPPED-1/predictions"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.state").value("ROUTE_INACTIVE"))
                .andExpect(jsonPath("$.message").value("Tuyến đã ngừng sử dụng"))
                .andExpect(jsonPath("$.stops.length()").value(0));
    }

    private long createStation(String token, String name, double lat, double lng) throws Exception {
        return read(mvc.perform(post("/api/v1/admin/stations").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"AT-" + STATION_CODES.incrementAndGet() + "\",\"name\":\"" + name
                                + "\",\"lat\":" + lat + ",\"lng\":" + lng + "}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asLong();
    }

    private MockHttpServletRequestBuilder saveStation(String token, Long id, String code, String name) {
        return (id == null ? post("/api/v1/admin/stations") : put("/api/v1/admin/stations/" + id))
                .header("Authorization", token).contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"" + code + "\",\"name\":\"" + name + "\",\"lat\":10.77,\"lng\":106.69}");
    }

    private JsonNode importStations(String token, String csv) throws Exception {
        return read(mvc.perform(multipart("/api/v1/admin/imports/stations")
                        .file(new MockMultipartFile("file", "stations.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8)))
                        .header("Authorization", token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private long createRoute(String token, String code, long... stationIds) throws Exception {
        StringBuilder stops = new StringBuilder();
        for (int i = 0; i < stationIds.length; i++) {
            stops.append(i == 0 ? "" : ",").append("{\"seq\":").append(i + 1).append(",\"stationId\":")
                    .append(stationIds[i]).append('}');
        }
        String body = "{\"code\":\"" + code + "\",\"name\":\"Tuyến kiểm thử " + code + "\",\"outbound\":[" + stops + "]}";
        return read(mvc.perform(post("/api/v1/admin/routes").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asLong();
    }

    private JsonNode outboundStops(long routeId) throws Exception {
        return read(mvc.perform(get("/api/v1/routes/" + routeId)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).get("directions").get(0).get("stops");
    }

    /** Figma "Ngừng sử dụng lộ trình / lịch chạy": a stopped direction or timetable is hidden but kept. */
    @Test
    void stoppedDirectionAndTimetableAreHiddenButKept() throws Exception {
        String token = adminToken();
        long a = createStation(token, "Trạm chiều ngừng A", 10.7700, 106.6900);
        long b = createStation(token, "Trạm chiều ngừng B", 10.7800, 106.7000);
        long route = createRoute(token, "REG-DIR", a, b);
        mvc.perform(put("/api/v1/admin/routes/" + route + "/schedules/0").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"departures\":[\"05:00\",\"05:30\"]}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/routes/" + route)).andExpect(jsonPath("$.directions[0].departures.length()").value(2));

        mvc.perform(post("/api/v1/admin/routes/" + route + "/schedules/0/deactivate").header("Authorization", token))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/routes/" + route)).andExpect(jsonPath("$.directions[0].departures.length()").value(0));
        mvc.perform(put("/api/v1/admin/routes/" + route + "/schedules/0").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"departures\":[\"06:00\"]}"))
                .andExpect(status().isConflict());

        mvc.perform(post("/api/v1/admin/routes/" + route + "/stops/0/deactivate").header("Authorization", token))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/routes/" + route)).andExpect(jsonPath("$.directions.length()").value(0));
        mvc.perform(get("/api/v1/stations/" + a)).andExpect(jsonPath("$.routes.length()").value(0));
        // The records stay and the Admin list says they are stopped.
        mvc.perform(get("/api/v1/admin/routes").param("q", "REG-DIR").header("Authorization", token))
                .andExpect(jsonPath("$[0].directions[0].stopCount").value(2))
                .andExpect(jsonPath("$[0].directions[0].departureCount").value(2))
                .andExpect(jsonPath("$[0].directions[0].stopsActive").value(false))
                .andExpect(jsonPath("$[0].directions[0].scheduleActive").value(false));

        mvc.perform(post("/api/v1/admin/routes/" + route + "/stops/0/activate").header("Authorization", token))
                .andExpect(status().isOk());
        mvc.perform(get("/api/v1/routes/" + route)).andExpect(jsonPath("$.directions.length()").value(1));
    }

    @Test
    void importHistoryContainsTheLegacySeed() throws Exception {
        String response = mvc.perform(get("/api/v1/admin/imports").header("Authorization", adminToken()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(read(response).valueStream().map(job -> job.get("kind").asString())).contains("LEGACY_SEED");
    }
}
