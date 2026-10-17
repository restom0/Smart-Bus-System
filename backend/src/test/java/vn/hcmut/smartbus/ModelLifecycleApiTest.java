package vn.hcmut.smartbus;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.UnaryOperator;
import java.util.stream.Stream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import org.junit.jupiter.api.MethodOrderer;
import org.junit.jupiter.api.Order;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestMethodOrder;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.ResultActions;

import tools.jackson.databind.JsonNode;

import vn.hcmut.smartbus.evaluation.EvaluationWorker;
import vn.hcmut.smartbus.model.ModelDtos.ModelSummary;
import vn.hcmut.smartbus.model.ModelService;
import vn.hcmut.smartbus.support.ApiTestSupport;
import vn.hcmut.smartbus.vehicle.VehiclePosition;
import vn.hcmut.smartbus.vehicle.VehiclePositionStore;

/**
 * UC-07 → UC-08 (automatic) → UC-11 → UC-09 → UC-03 on fixtures produced by the training pipeline
 * (ml/scripts/make_backend_fixtures.py). Steps run in order and share the database.
 */
@TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class ModelLifecycleApiTest extends ApiTestSupport {

    private static final String VEHICLE = "50F-010.38"; // seeded on route 01
    private static final AtomicInteger STATION_CODES = new AtomicInteger();

    @Autowired
    EvaluationWorker worker;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    VehiclePositionStore positions;

    @Autowired
    ModelService models;

    /** AC-17: output in seconds is rejected with the failed condition and nothing is stored. */
    @Test
    @Order(1)
    void packageInSecondsIsRejected() throws Exception {
        JsonNode result = read(upload("seconds.zip", fixture("seconds.zip"))
                .andExpect(status().isUnprocessableContent()).andReturn().getResponse().getContentAsString());
        assertThat(result.get("accepted").asBoolean()).isFalse();
        assertThat(result.get("checks").valueStream()
                .filter(c -> !c.get("passed").asBoolean()).map(c -> c.get("detail").asString()))
                .anyMatch(detail -> detail.contains("phút"));
        mvc.perform(get("/api/v1/models").header("Authorization", scientistToken()))
                .andExpect(jsonPath("$.length()").value(0));
    }

    /** AC-25 (first half): no test set yet, so the package waits with a reason. */
    @Test
    @Order(2)
    void forestWaitsWhileThereIsNoTestSet() throws Exception {
        JsonNode result = read(upload("rf.zip", fixture("rf.zip")).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString());
        assertThat(result.get("model").get("status").asString()).isEqualTo("PENDING_EVALUATION");
        assertThat(result.get("evaluationNote").asString()).contains("Chưa có bộ test hợp lệ");
    }

    /** AC-23: a test set without the label column is rejected and the import history keeps the reason. */
    @Test
    @Order(3)
    void testSetWithoutLabelIsRejected() throws Exception {
        JsonNode outcome = read(importTestSet("test-set-no-label.csv", "test-hcm", 1)
                .andExpect(status().isUnprocessableContent()).andReturn().getResponse().getContentAsString());
        assertThat(outcome.get("errors").valueStream().map(e -> e.get("message").asString()))
                .anyMatch(message -> message.contains("minutes_to_arrival"));
        mvc.perform(get("/api/v1/admin/imports/" + outcome.get("importJobId").asLong())
                        .header("Authorization", adminToken()))
                .andExpect(jsonPath("$.job.status").value("FAILED"));
    }

    /** AC-25 (second half), UC-11: once the Admin sets a current test set, waiting packages are evaluated. */
    @Test
    @Order(4)
    void settingTheCurrentTestSetEvaluatesWaitingPackages() throws Exception {
        long testSetId = read(importTestSet("test-set.csv", "test-hcm", 1).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString()).get("testSet").get("id").asLong();
        mvc.perform(post("/api/v1/admin/test-sets/" + testSetId + "/current").header("Authorization", adminToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.current").value(true));
        worker.drain();
        mvc.perform(get("/api/v1/models").header("Authorization", scientistToken()))
                .andExpect(jsonPath("$[0].status").value("EVALUATED"))
                .andExpect(jsonPath("$[0].evaluation.sampleCount").value(400));
    }

    /**
     * AC-18, AC-20, AC-19: uploads are evaluated without any manual step; the table fills as baselines arrive. A second
     * version of the same algorithm is shown but is not a third baseline method (F6 of the 13/10 review).
     */
    @Test
    @Order(5)
    void comparisonCompletesWithThreeBaselines() throws Exception {
        upload("lr.zip", fixture("lr.zip")).andExpect(status().isCreated());
        upload("dt.zip", fixture("dt.zip")).andExpect(status().isCreated());
        upload("lr-copy.zip", repack(fixture("lr.zip"), metadata -> field(metadata, "version", "lr-fixture-copy"), false))
                .andExpect(status().isCreated());
        worker.drain();
        mvc.perform(get("/api/v1/evaluations/comparison").header("Authorization", scientistToken()))
                .andExpect(jsonPath("$.rows.length()").value(4))
                .andExpect(jsonPath("$.baselineCount").value(2))
                .andExpect(jsonPath("$.complete").value(false))
                .andExpect(jsonPath("$.note").value("Chưa đủ baseline: cần 3 thuật toán khác nhau, hiện có 2"));

        upload("svr.zip", fixture("svr.zip")).andExpect(status().isCreated());
        worker.drain();
        JsonNode comparison = read(mvc.perform(get("/api/v1/evaluations/comparison").header("Authorization", adminToken()))
                .andReturn().getResponse().getContentAsString());
        assertThat(comparison.get("complete").asBoolean()).isTrue();
        assertThat(comparison.get("baselineCount").asInt()).isEqualTo(3);
        assertThat(comparison.get("rows").size()).isEqualTo(5);
        // Identical versions tie, so "MAE thấp nhất" marks exactly the rows with the lowest MAE.
        double lowest = comparison.get("rows").valueStream().mapToDouble(r -> r.get("mae").asDouble()).min().orElseThrow();
        assertThat(comparison.get("rows").valueStream())
                .allMatch(r -> r.get("bestMae").asBoolean() == (r.get("mae").asDouble() == lowest));
        assertThat(comparison.get("rows").valueStream().allMatch(r -> r.get("sampleCount").asInt() == 400)).isTrue();
    }

    /** AC-14: only a Random Forest can serve. */
    @Test
    @Order(6)
    void baselineCannotBeActivated() throws Exception {
        long svrId = modelId("svr-fixture");
        mvc.perform(post("/api/v1/admin/models/" + svrId + "/activate").header("Authorization", adminToken()))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.errors[0].message").value("Chỉ kích hoạt được phiên bản Random Forest Regression"));
    }

    /** UC-09 then UC-03: activated forest serves predictions for a live vehicle. */
    @Test
    @Order(7)
    void activatedForestPredictsArrivals() throws Exception {
        mvc.perform(post("/api/v1/admin/models/" + modelId("rf-fixture") + "/activate").header("Authorization", adminToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.active").value(true));
        JsonNode stops = read(mvc.perform(get("/api/v1/routes/1")).andReturn().getResponse().getContentAsString())
                .get("directions").get(0).get("stops");
        JsonNode third = stops.get(2);
        ingest(VEHICLE, Instant.now().getEpochSecond(), third.get("lat").asDouble(), third.get("lng").asDouble())
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accepted").value(1));
        JsonNode prediction = read(mvc.perform(get("/api/v1/vehicles/" + VEHICLE + "/predictions"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(prediction.get("state").asString()).isEqualTo("OK");
        assertThat(prediction.get("sourceLabel").asString()).isEqualTo("Dự đoán");
        assertThat(prediction.get("stops").size()).isGreaterThan(0);
        assertThat(prediction.get("stops").get(0).get("seq").asInt()).isGreaterThan(third.get("seq").asInt());

        mvc.perform(get("/api/v1/stations/" + stops.get(stops.size() - 1).get("stationId").asLong() + "/arrivals"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.modelAvailable").value(true));
    }

    /** AC-08 / BR-04: a fix older than 120 s gives no minutes. */
    @Test
    @Order(8)
    void stalePositionShowsNotUpdated() throws Exception {
        JsonNode stops = read(mvc.perform(get("/api/v1/routes/1")).andReturn().getResponse().getContentAsString())
                .get("directions").get(0).get("stops");
        JsonNode stop = stops.get(1);
        ingest("50F-010.71", Instant.now().minusSeconds(200).getEpochSecond(), stop.get("lat").asDouble(),
                stop.get("lng").asDouble()).andExpect(status().isOk());
        mvc.perform(get("/api/v1/vehicles/50F-010.71/predictions"))
                .andExpect(jsonPath("$.state").value("STALE_POSITION"))
                .andExpect(jsonPath("$.message").value("Dữ liệu xe chưa cập nhật"))
                .andExpect(jsonPath("$.stops.length()").value(0));
    }

    /** AC-15: rollback returns to the previously active forest and adds a history row. */
    @Test
    @Order(9)
    void rollbackReturnsToThePreviousForest() throws Exception {
        upload("rf-2.zip", renameVersion(fixture("rf.zip"), "rf-fixture-2")).andExpect(status().isCreated());
        worker.drain();
        String token = adminToken();
        mvc.perform(post("/api/v1/admin/models/" + modelId("rf-fixture-2") + "/activate").header("Authorization", token))
                .andExpect(status().isOk());
        mvc.perform(post("/api/v1/admin/models/rollback").header("Authorization", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value("rf-fixture"))
                .andExpect(jsonPath("$.active").value(true));
        mvc.perform(get("/api/v1/models/activations").header("Authorization", token))
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].action").value("ROLLBACK"));
    }

    @Test
    @Order(10)
    void duplicateVersionIsRejected() throws Exception {
        upload("rf.zip", fixture("rf.zip")).andExpect(status().isUnprocessableContent());
    }

    /** F2 of the 13/10 review: without the train/validation trips the separation from the test set cannot be shown. */
    @Test
    @Order(11)
    void packageWithoutTrainingTripsIsRejected() throws Exception {
        JsonNode result = rejected(upload("no-trips.zip",
                repack(fixture("rf.zip"), metadata -> field(metadata, "version", "rf-no-trips"), true)));
        assertThat(failedDetails(result)).anyMatch(detail -> detail.startsWith("Thiếu trips.txt"));
    }

    /** F2: when the pipeline recorded the hash of trips.txt, the file in the package has to match it. */
    @Test
    @Order(12)
    void tripsHaveToMatchTheHashRecordedByThePipeline() throws Exception {
        JsonNode result = rejected(upload("bad-hash.zip", repack(fixture("rf.zip"),
                metadata -> field(field(metadata, "version", "rf-bad-hash"), "trips_sha256", "0".repeat(64)), false)));
        assertThat(failedDetails(result)).anyMatch(detail -> detail.contains("không khớp trips_sha256"));

        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(entry(fixture("rf.zip"), "trips.txt")));
        upload("hashed.zip", repack(fixture("rf.zip"),
                metadata -> field(field(metadata, "version", "rf-hashed"), "trips_sha256", hash), false))
                .andExpect(status().isCreated());
        worker.drain();
    }

    /** F1: a baseline declared as a Random Forest in metadata.json is rejected at upload. */
    @Test
    @Order(13)
    void baselineDeclaredAsForestIsRejected() throws Exception {
        JsonNode result = rejected(upload("lr-as-forest.zip", repack(fixture("lr.zip"),
                metadata -> field(field(metadata, "version", "lr-as-forest"), "family", "random_forest"), false)));
        assertThat(failedDetails(result)).anyMatch(detail -> detail.contains("không khớp thuật toán LinearRegression"));
    }

    /** F1: renaming the algorithm too does not change the model inside the package; neither is one tree a forest. */
    @Test
    @Order(14)
    void baselinesRenamedAsForestAreRejected() throws Exception {
        for (String name : List.of("lr.zip", "dt.zip")) {
            JsonNode result = rejected(upload(name, repack(fixture(name), metadata -> field(field(field(metadata,
                    "version", "renamed-" + name), "family", "random_forest"), "algorithm", "RandomForestRegressor"),
                    false)));
            assertThat(failedDetails(result)).as(name)
                    .anyMatch(detail -> detail.contains("không phải mô hình RandomForestRegressor"));
        }
    }

    /** F1: a version stored with the wrong family before the structure check existed cannot serve either. */
    @Test
    @Order(15)
    void storedBaselineMarkedAsForestCannotBeActivated() throws Exception {
        long linear = modelId("lr-fixture");
        jdbc.update("update model_version set family = 'RANDOM_FOREST' where id = ?", linear);
        try {
            JsonNode error = read(mvc.perform(post("/api/v1/admin/models/" + linear + "/activate")
                            .header("Authorization", adminToken()))
                    .andExpect(status().isUnprocessableContent()).andReturn().getResponse().getContentAsString());
            assertThat(error.get("errors").valueStream().map(issue -> issue.get("message").asString()))
                    .contains("Chỉ kích hoạt được phiên bản Random Forest Regression")
                    .anyMatch(message -> message.contains("không phải mô hình RandomForestRegressor"));
        } finally {
            jdbc.update("update model_version set family = 'BASELINE' where id = ?", linear);
        }
        mvc.perform(get("/api/v1/models").header("Authorization", adminToken()))
                .andExpect(jsonPath("$[?(@.active == true)].code").value("rf-fixture"));
    }

    /**
     * F4: a route and direction shows at most 3 vehicles in total; vehicles with a prediction come before those
     * without one.
     */
    @Test
    @Order(16)
    void stationShowsAtMostThreeVehiclesPerDirection() throws Exception {
        String admin = adminToken();
        long start = station(admin, "Kiểm thử giới hạn xe đầu", 10.77, 106.69);
        long target = station(admin, "Kiểm thử giới hạn xe đích", 10.78, 106.70);
        long full = route(admin, "REG-LIMIT-A", start, target);
        long partly = route(admin, "REG-LIMIT-B", start, target);
        for (int i = 0; i < 6; i++) {
            positions.save(position("REG-A-" + i, full, i < 3 ? 0 : 200));
            positions.save(position("REG-B-" + i, partly, i < 2 ? 0 : 200));
        }
        JsonNode arrivals = read(mvc.perform(get("/api/v1/stations/" + target + "/arrivals"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());

        List<JsonNode> fullGroup = arrivals(arrivals, full);
        assertThat(fullGroup).hasSize(3);
        assertThat(fullGroup).allSatisfy(arrival -> {
            assertThat(Instant.parse(arrival.get("validUntil").asString()))
                    .isEqualTo(Instant.parse(arrival.get("observedAt").asString()).plusSeconds(120));
            assertThat(Instant.parse(arrival.get("etaAt").asString())).isNotNull();
            assertThat(arrival.get("source").asString()).isEqualTo("UNKNOWN");
        });
        assertThat(fullGroup).allMatch(arrival -> !arrival.get("state").asString().equals("UNAVAILABLE"));
        assertThat(fullGroup.stream().map(arrival -> arrival.get("plate").asString()))
                .containsExactlyInAnyOrder("REG-A-0", "REG-A-1", "REG-A-2");

        List<String> states = arrivals(arrivals, partly).stream().map(arrival -> arrival.get("state").asString()).toList();
        assertThat(states).hasSize(3);
        assertThat(states.subList(0, 2)).doesNotContain("UNAVAILABLE");
        assertThat(states.get(2)).isEqualTo("UNAVAILABLE");
        assertThat(arrivals(arrivals, partly).get(2).get("reason").asString()).isEqualTo("Dữ liệu xe chưa cập nhật");

        // AC-06: five vehicles with a valid prediction give the three soonest, in ascending order
        long five = route(admin, "REG-LIMIT-C", start, target);
        for (int i = 0; i < 5; i++) {
            positions.save(new VehiclePosition("REG-C-" + i, five, 0, 10.77, 106.69, 18, null, Instant.now(), 250 * i));
        }
        List<JsonNode> soonest = arrivals(read(mvc.perform(get("/api/v1/stations/" + target + "/arrivals"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()), five);
        assertThat(soonest).hasSize(3)
                .allMatch(arrival -> !arrival.get("state").asString().equals("UNAVAILABLE"));
        assertThat(soonest.stream()
                .map(arrival -> arrival.get("state").asString().equals("ARRIVING") ? 0 : arrival.get("minutes").asInt())
                .toList()).isSorted();
    }

    /**
     * AC-26, AC-27 and F2 for packages stored before trips.txt was required: a new current test set evaluates every
     * stored package again without changing the serving model, the results of each version stay apart, and a package
     * without trips is not evaluated.
     */
    @Test
    @Order(17)
    void newCurrentTestSetKeepsTheServingModelAndTheResultsApart() throws Exception {
        String admin = adminToken();
        JsonNode before = comparison(null);
        long v1 = before.get("testSet").get("id").asLong();
        long copy = modelId("lr-fixture-copy");
        jdbc.update("delete from model_training_trip where model_version_id = ?", copy);

        long v2 = read(importTestSet("test-set.csv", "test-hcm", 2).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString()).get("testSet").get("id").asLong();
        mvc.perform(post("/api/v1/admin/test-sets/" + v2 + "/current").header("Authorization", admin))
                .andExpect(status().isOk());
        worker.drain();

        mvc.perform(get("/api/v1/models").header("Authorization", admin))
                .andExpect(jsonPath("$[?(@.active == true)].code").value("rf-fixture"));
        assertThat(comparison(v1).get("rows")).isEqualTo(before.get("rows"));
        JsonNode after = comparison(null);
        assertThat(after.get("testSet").get("version").asInt()).isEqualTo(2);
        assertThat(after.get("complete").asBoolean()).isTrue();
        List<String> codes = after.get("rows").valueStream().map(row -> row.get("modelCode").asString()).toList();
        assertThat(codes).contains("rf-fixture", "lr-fixture", "dt-fixture", "svr-fixture")
                .doesNotContain("lr-fixture-copy");

        JsonNode jobs = read(mvc.perform(get("/api/v1/models/" + copy + "/evaluations").header("Authorization", admin))
                .andReturn().getResponse().getContentAsString());
        JsonNode onV2 = jobs.valueStream().filter(job -> job.get("testSetId").asLong() == v2).findFirst().orElseThrow();
        assertThat(onV2.get("status").asString()).isEqualTo("FAILED");
        assertThat(onV2.get("message").asString()).contains("thiếu danh sách chuyến");
    }

    /**
     * UC-09 with two Admins at once: activations run one after the other, so the second one records the version the
     * first one activated as its previous version and the history stays one chain.
     */
    @Test
    @Order(18)
    void simultaneousActivationsKeepOneHistoryChain() throws Exception {
        List<Long> forests = List.of(modelId("rf-fixture-2"), modelId("rf-hashed"));
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService admins = Executors.newFixedThreadPool(forests.size());
        try {
            List<Future<ModelSummary>> runs = forests.stream().map(id -> admins.submit(() -> {
                start.await();
                return models.activate(id, "admin", null);
            })).toList();
            start.countDown();
            for (Future<ModelSummary> run : runs) {
                run.get(60, TimeUnit.SECONDS);
            }
        } finally {
            admins.shutdownNow();
        }
        String admin = adminToken();
        JsonNode history = read(mvc.perform(get("/api/v1/models/activations").header("Authorization", admin))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        JsonNode latest = history.get(0);
        JsonNode before = history.get(1);
        assertThat(List.of(before.get("newCode").asString(), latest.get("newCode").asString()))
                .containsExactlyInAnyOrder("rf-fixture-2", "rf-hashed");
        assertThat(before.get("previousCode").asString()).isEqualTo("rf-fixture");
        assertThat(latest.get("previousCode").asString()).isEqualTo(before.get("newCode").asString());

        mvc.perform(post("/api/v1/admin/models/" + modelId("rf-fixture") + "/activate").header("Authorization", admin))
                .andExpect(status().isOk());
    }

    /** UC-08: a job left RUNNING by a worker that crashed is queued again at startup and then evaluated. */
    @Test
    @Order(19)
    void jobInterruptedByACrashRunsAgainAfterRestart() throws Exception {
        long job = jdbc.queryForObject("""
                select j.id from evaluation_job j join test_set t on t.id = j.test_set_id
                where t.is_current and j.model_version_id = ?""", Long.class, modelId("dt-fixture"));
        jdbc.update("update evaluation_job set status = 'RUNNING', started_at = now(), finished_at = null where id = ?",
                job);
        worker.drain();
        assertThat(jdbc.queryForObject("select status from evaluation_job where id = ?", String.class, job))
                .isEqualTo("RUNNING");

        worker.run(new DefaultApplicationArguments());
        worker.drain();
        assertThat(jdbc.queryForObject("select status from evaluation_job where id = ?", String.class, job))
                .isEqualTo("SUCCEEDED");
        assertThat(jdbc.queryForObject("select finished_at is not null and mae is not null from evaluation_job"
                + " where id = ?", Boolean.class, job)).isTrue();
    }

    /**
     * R2 of the second review: an Admin who confirms against an older history (another Admin activated in between)
     * is refused with 409 and nothing changes; with the latest history the same rollback goes through.
     */
    @Test
    @Order(20)
    void actionsOnAnOutdatedHistoryAreRefused() throws Exception {
        String admin = adminToken();
        long latest = read(mvc.perform(get("/api/v1/models/activations").header("Authorization", admin))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get(0).get("id").asLong();
        String seen = Long.toString(latest - 1);
        mvc.perform(post("/api/v1/admin/models/rollback").param("expectedActivationId", seen)
                        .header("Authorization", admin))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message", startsWith("Lịch sử kích hoạt vừa thay đổi")));
        mvc.perform(post("/api/v1/admin/models/" + modelId("rf-fixture-2") + "/activate")
                        .param("expectedActivationId", seen).header("Authorization", admin))
                .andExpect(status().isConflict());
        mvc.perform(get("/api/v1/models/activations").header("Authorization", admin))
                .andExpect(jsonPath("$[0].id").value(latest));

        mvc.perform(post("/api/v1/admin/models/rollback").param("expectedActivationId", Long.toString(latest))
                        .header("Authorization", admin))
                .andExpect(status().isOk());
        mvc.perform(post("/api/v1/admin/models/" + modelId("rf-fixture") + "/activate").header("Authorization", admin))
                .andExpect(status().isOk());
    }

    private JsonNode rejected(ResultActions upload) throws Exception {
        JsonNode result = read(upload.andExpect(status().isUnprocessableContent())
                .andReturn().getResponse().getContentAsString());
        assertThat(result.get("accepted").asBoolean()).isFalse();
        return result;
    }

    private static Stream<String> failedDetails(JsonNode result) {
        return result.get("checks").valueStream()
                .filter(check -> !check.get("passed").asBoolean())
                .map(check -> check.get("detail").asString());
    }

    private JsonNode comparison(Long testSetId) throws Exception {
        return read(mvc.perform(get("/api/v1/evaluations/comparison" + (testSetId == null ? "" : "?testSetId=" + testSetId))
                        .header("Authorization", scientistToken()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
    }

    private long station(String token, String name, double lat, double lng) throws Exception {
        return read(mvc.perform(post("/api/v1/admin/stations").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"ML-" + STATION_CODES.incrementAndGet() + "\",\"name\":\"" + name
                                + "\",\"lat\":" + lat + ",\"lng\":" + lng + "}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asLong();
    }

    private long route(String token, String code, long from, long to) throws Exception {
        String body = "{\"code\":\"" + code + "\",\"name\":\"Tuyến kiểm thử " + code + "\",\"outbound\":[{\"seq\":1,"
                + "\"stationId\":" + from + "},{\"seq\":2,\"stationId\":" + to + "}]}";
        return read(mvc.perform(post("/api/v1/admin/routes").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).get("id").asLong();
    }

    @Test
    @Order(21)
    void simulatedPositionKeepsItsSourceAndExpiryOnEveryPublicApi() throws Exception {
        String admin = adminToken();
        long start = station(admin, "Nguồn vị trí đầu", 10.77, 106.69);
        long target = station(admin, "Nguồn vị trí đích", 10.78, 106.70);
        long route = route(admin, "REG-SOURCE", start, target);
        Instant observed = Instant.now().minusSeconds(2);
        positions.save(new VehiclePosition("REG-SOURCE-1", route, 0, 10.77, 106.69, 18, null, observed, 0,
                VehiclePosition.Source.SIMULATED));
        for (String path : List.of("/api/v1/vehicles/REG-SOURCE-1/predictions",
                "/api/v1/routes/" + route + "/vehicles?direction=0",
                "/api/v1/stations/" + target + "/arrivals")) {
            JsonNode response = read(mvc.perform(get(path)).andExpect(status().isOk())
                    .andReturn().getResponse().getContentAsString());
            JsonNode position = path.contains("/stations/") ? response.get("groups").get(0).get("arrivals").get(0)
                    : response.isArray() ? response.get(0) : response;
            assertThat(position.get("source").asString()).isEqualTo("SIMULATED");
            assertThat(Instant.parse(position.get("validUntil").asString())).isEqualTo(observed.plusSeconds(120));
        }
    }

    private static VehiclePosition position(String plate, long routeId, int ageSeconds) {
        return new VehiclePosition(plate, routeId, 0, 10.77, 106.69, 18, null, Instant.now().minusSeconds(ageSeconds), 0);
    }

    private static List<JsonNode> arrivals(JsonNode stationArrivals, long routeId) {
        return stationArrivals.get("groups").valueStream()
                .filter(group -> group.get("routeId").asLong() == routeId)
                .findFirst().orElseThrow()
                .get("arrivals").valueStream().toList();
    }

    /** Sets a string field of metadata.json, adding it when the package does not have it. */
    private static String field(String metadata, String name, String value) {
        String pattern = "\"" + name + "\"\\s*:\\s*\"[^\"]*\"";
        String replacement = "\"" + name + "\": \"" + value + "\"";
        return metadata.matches("(?s).*" + pattern + ".*")
                ? metadata.replaceFirst(pattern, replacement)
                : metadata.replaceFirst("\\{", "{" + replacement + ", ");
    }

    private static byte[] repack(byte[] zip, UnaryOperator<String> metadata, boolean withoutTrips) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip));
                ZipOutputStream zipOut = new ZipOutputStream(out)) {
            ZipEntry entry;
            while ((entry = in.getNextEntry()) != null) {
                byte[] content = in.readAllBytes();
                if (withoutTrips && entry.getName().equals("trips.txt")) {
                    continue;
                }
                if (entry.getName().equals("metadata.json")) {
                    content = metadata.apply(new String(content, StandardCharsets.UTF_8)).getBytes(StandardCharsets.UTF_8);
                }
                zipOut.putNextEntry(new ZipEntry(entry.getName()));
                zipOut.write(content);
                zipOut.closeEntry();
            }
        }
        return out.toByteArray();
    }

    private static byte[] entry(byte[] zip, String name) throws IOException {
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip))) {
            ZipEntry entry;
            while ((entry = in.getNextEntry()) != null) {
                if (entry.getName().equals(name)) {
                    return in.readAllBytes();
                }
            }
        }
        throw new IllegalStateException("No " + name + " in the package");
    }

    private ResultActions upload(String name, byte[] content) throws Exception {
        return mvc.perform(multipart("/api/v1/ds/models")
                .file(new MockMultipartFile("file", name, "application/zip", content))
                .header("Authorization", scientistToken()));
    }

    private ResultActions importTestSet(String fixture, String code, int version) throws Exception {
        return mvc.perform(multipart("/api/v1/admin/test-sets")
                .file(new MockMultipartFile("file", fixture, "text/csv", fixture(fixture)))
                .param("code", code).param("version", Integer.toString(version))
                .param("source", "Pipeline synthetic test split")
                .header("Authorization", adminToken()));
    }

    private ResultActions ingest(String plate, long epochSeconds, double lat, double lng) throws Exception {
        String body = """
                {"waypoints":[{"vehicle":"%s","datetime":%d,"x":%s,"y":%s,"speed":18.0}]}"""
                .formatted(plate, epochSeconds, lng, lat);
        return mvc.perform(post("/api/v1/ingest/positions").header("X-Api-Key", "test-ingest-key")
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private long modelId(String code) throws Exception {
        JsonNode models = read(mvc.perform(get("/api/v1/models").header("Authorization", adminToken()))
                .andReturn().getResponse().getContentAsString());
        return models.valueStream().filter(m -> m.get("code").asString().equals(code)).findFirst()
                .orElseThrow().get("id").asLong();
    }

    /** Same model under another version code (the package must be stored as a new version). */
    private static byte[] renameVersion(byte[] zip, String version) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip));
                ZipOutputStream zipOut = new ZipOutputStream(out)) {
            ZipEntry entry;
            while ((entry = in.getNextEntry()) != null) {
                byte[] content = in.readAllBytes();
                if (entry.getName().equals("metadata.json")) {
                    content = new String(content, StandardCharsets.UTF_8)
                            .replaceFirst("\"version\": \"[^\"]+\"", "\"version\": \"" + version + "\"")
                            .getBytes(StandardCharsets.UTF_8);
                }
                zipOut.putNextEntry(new ZipEntry(entry.getName()));
                zipOut.write(content);
                zipOut.closeEntry();
            }
        }
        return out.toByteArray();
    }
}
