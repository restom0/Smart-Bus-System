package vn.hcmut.smartbus;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

import vn.hcmut.smartbus.support.ApiTestSupport;

/**
 * R3 and R4 of the second review (13/10): a value longer than its column, or a metadata.json that is not an object,
 * is reported on its own field, line or check instead of ending in HTTP 500. Only valid station rows are stored.
 */
class InputLimitsApiTest extends ApiTestSupport {

    /** R4: metadata.json holding the JSON literal null. */
    @Test
    void nullMetadataIsReportedAsACheck() throws Exception {
        assertThat(rejected(rfWith("metadata.json", bytes("null"))))
                .containsExactly("metadata.json phải là một đối tượng JSON");
    }

    @Test
    void metadataValuesThatDoNotFitAreReportedAsChecks() throws Exception {
        assertThat(rejected(rfWithMetadata(metadata -> metadata.putArray("features").addNull())))
                .contains("Có đặc trưng không có tên");
        assertThat(rejected(rfWithMetadata(metadata -> metadata.put("version", "v".repeat(65)))))
                .contains("Mã phiên bản tối đa 64 ký tự");
        assertThat(rejected(rfWithMetadata(metadata -> metadata.put("data_version", "d".repeat(129)))))
                .anyMatch(detail -> detail.contains("data_version tối đa 128 ký tự"));
        assertThat(rejected(rfWithMetadata(metadata -> metadata.put("pipeline_version", "p".repeat(65)))))
                .anyMatch(detail -> detail.contains("pipeline_version tối đa 64 ký tự"));
        assertThat(rejected(rfWith("trips.txt", bytes("t".repeat(129) + "\n"))))
                .anyMatch(detail -> detail.contains("mã chuyến dài hơn 128 ký tự"));
    }

    /** R3: an oversized name or address is an error on its line; the valid row is still added. */
    @Test
    void stationImportReportsOversizedValuesOnTheirLine() throws Exception {
        String token = adminToken();
        String csv = "code,name,address,lat,lng\n"
                + "LIM-OK,Trạm giới hạn hợp lệ,,10.7,106.7\n"
                + "LIM-NAME," + "N".repeat(256) + ",,10.8,106.8\n"
                + "LIM-ADDR,Trạm địa chỉ dài," + "A".repeat(513) + ",10.9,106.9\n";
        JsonNode job = read(mvc.perform(multipart("/api/v1/admin/imports/stations")
                        .file(new MockMultipartFile("file", "long.csv", "text/csv", bytes(csv)))
                        .header("Authorization", token))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(job.get("receivedCount").asInt()).isEqualTo(3);
        assertThat(job.get("errorCount").asInt()).isEqualTo(2);
        mvc.perform(get("/api/v1/admin/imports/" + job.get("id").asLong()).header("Authorization", token))
                .andExpect(jsonPath("$.errors[0].lineNo").value(3))
                .andExpect(jsonPath("$.errors[0].field").value("name"))
                .andExpect(jsonPath("$.errors[0].message").value("Tên trạm tối đa 255 ký tự"))
                .andExpect(jsonPath("$.errors[1].lineNo").value(4))
                .andExpect(jsonPath("$.errors[1].field").value("address"))
                .andExpect(jsonPath("$.errors[1].message").value("Địa chỉ tối đa 512 ký tự"));
        mvc.perform(get("/api/v1/admin/stations").param("q", "lim-ok").header("Authorization", token))
                .andExpect(jsonPath("$.length()").value(1));
    }

    /** R3 in the forms: the length is that of the stored text, so decomposed input that fits once composed is kept. */
    @Test
    void oversizedFormValuesAreReportedOnTheirField() throws Exception {
        String token = adminToken();
        mvc.perform(post("/api/v1/admin/stations").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"LIM-F1\",\"name\":\"" + "N".repeat(256) + "\",\"lat\":10.7,\"lng\":106.7}"))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.errors[0].field").value("name"))
                .andExpect(jsonPath("$.errors[0].message").value("Tên trạm tối đa 255 ký tự"));
        mvc.perform(post("/api/v1/admin/stations").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"LIM-F2\",\"name\":\"" + "ạ".repeat(255) + "\",\"lat\":10.7,\"lng\":106.7}"))
                .andExpect(status().isCreated());

        String route = "{\"code\":\"LIM-R\",\"name\":\"" + "R".repeat(256) + "\",\"routeType\":\"" + "T".repeat(65)
                + "\",\"operatorName\":\"" + "O".repeat(256)
                + "\",\"outbound\":[{\"seq\":1,\"stationId\":1},{\"seq\":2,\"stationId\":2}]}";
        JsonNode error = read(mvc.perform(post("/api/v1/admin/routes").header("Authorization", token)
                        .contentType(MediaType.APPLICATION_JSON).content(route))
                .andExpect(status().isUnprocessableContent()).andReturn().getResponse().getContentAsString());
        assertThat(error.get("errors").valueStream().map(issue -> issue.get("field").asString()).toList())
                .contains("name", "routeType", "operatorName");
    }

    /** A test set source or trip id longer than its column is an import error; an overlong code is still recorded. */
    @Test
    void testSetValuesThatDoNotFitAreReported() throws Exception {
        String csv = new String(fixture("test-set.csv"), StandardCharsets.UTF_8);
        String longTrip = csv.replaceFirst("\n50F01071-20260915-4,", "\n" + "T".repeat(129) + ",");
        assertThat(messages(rejectedTestSet(bytes(longTrip), "limits", "Nguồn kiểm thử")))
                .contains("trip_id tối đa 128 ký tự");
        assertThat(messages(rejectedTestSet(fixture("test-set.csv"), "limits", "s".repeat(256))))
                .contains("Nguồn dữ liệu tối đa 255 ký tự");

        JsonNode outcome = rejectedTestSet(fixture("test-set.csv"), "a".repeat(100), "Nguồn kiểm thử");
        JsonNode history = read(mvc.perform(get("/api/v1/admin/imports/" + outcome.get("importJobId").asLong())
                        .header("Authorization", adminToken()))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(history.get("job").get("testSetCode").asString()).hasSize(64);
    }

    private List<String> rejected(byte[] zip) throws Exception {
        JsonNode result = read(mvc.perform(multipart("/api/v1/ds/models")
                        .file(new MockMultipartFile("file", "limits.zip", "application/zip", zip))
                        .header("Authorization", scientistToken()))
                .andExpect(status().isUnprocessableContent())
                .andReturn().getResponse().getContentAsString());
        assertThat(result.get("accepted").asBoolean()).isFalse();
        return result.get("checks").valueStream()
                .filter(check -> !check.get("passed").asBoolean())
                .map(check -> check.get("detail").asString())
                .toList();
    }

    private JsonNode rejectedTestSet(byte[] csv, String code, String source) throws Exception {
        return read(mvc.perform(multipart("/api/v1/admin/test-sets")
                        .file(new MockMultipartFile("file", "limits.csv", "text/csv", csv))
                        .param("code", code).param("version", "1").param("source", source)
                        .header("Authorization", adminToken()))
                .andExpect(status().isUnprocessableContent()).andReturn().getResponse().getContentAsString());
    }

    private static List<String> messages(JsonNode outcome) {
        return outcome.get("errors").valueStream().map(error -> error.get("message").asString()).toList();
    }

    /** rf.zip with its metadata changed and a version of its own, so no other check gets in the way. */
    private byte[] rfWithMetadata(Consumer<ObjectNode> change) throws IOException {
        ObjectNode metadata = (ObjectNode) json.readTree(entries(fixture("rf.zip")).get("metadata.json"));
        metadata.put("version", "limits-rf");
        change.accept(metadata);
        return rfWith("metadata.json", json.writeValueAsBytes(metadata));
    }

    private static byte[] rfWith(String name, byte[] content) throws IOException {
        Map<String, byte[]> entries = entries(fixture("rf.zip"));
        entries.put(name, content);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            for (Map.Entry<String, byte[]> entry : entries.entrySet()) {
                zip.putNextEntry(new ZipEntry(entry.getKey()));
                zip.write(entry.getValue());
                zip.closeEntry();
            }
        }
        return out.toByteArray();
    }

    private static Map<String, byte[]> entries(byte[] zip) throws IOException {
        Map<String, byte[]> entries = new LinkedHashMap<>();
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip))) {
            for (ZipEntry entry; (entry = in.getNextEntry()) != null; ) {
                entries.put(entry.getName(), in.readAllBytes());
            }
        }
        return entries;
    }

    private static byte[] bytes(String text) {
        return text.getBytes(StandardCharsets.UTF_8);
    }
}
