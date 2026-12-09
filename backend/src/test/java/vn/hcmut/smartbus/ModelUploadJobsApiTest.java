package vn.hcmut.smartbus;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Set;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import tools.jackson.databind.JsonNode;

import vn.hcmut.smartbus.support.ApiTestSupport;

/**
 * UC-07 through the background job API the web console uses. Only a rejected package is sent, so nothing is stored in
 * the database the other test classes share.
 */
class ModelUploadJobsApiTest extends ApiTestSupport {

    @Test
    void rejectedPackageFinishesAsAJobAndStoresNothing() throws Exception {
        String token = scientistToken();
        JsonNode queued = read(mvc.perform(multipart("/api/v1/ds/models/uploads")
                        .file(new MockMultipartFile("file", "seconds.zip", "application/zip", fixture("seconds.zip")))
                        .header("Authorization", token))
                .andExpect(status().isAccepted())
                .andExpect(header().string("Location", startsWith("/api/v1/ds/models/uploads/")))
                .andReturn().getResponse().getContentAsString());
        assertThat(queued.get("fileName").asString()).isEqualTo("seconds.zip");
        assertThat(queued.get("status").asString()).isIn("QUEUED", "CHECKING", "DONE");

        String id = queued.get("id").asString();
        JsonNode job = poll(id, token);
        assertThat(job.get("status").asString()).isEqualTo("DONE");
        JsonNode result = job.get("result");
        assertThat(result.get("accepted").asBoolean()).isFalse();
        assertThat(result.get("checks").valueStream().filter(c -> !c.get("passed").asBoolean())
                .map(c -> c.get("detail").asString())).anyMatch(detail -> detail.contains("phút"));
        mvc.perform(get("/api/v1/models").header("Authorization", token))
                .andExpect(r -> assertThat(read(r.getResponse().getContentAsString()).valueStream()
                        .noneMatch(m -> m.get("fileName") != null && "seconds.zip".equals(m.get("fileName").asString())))
                        .isTrue());
    }

    @Test
    void jobApiIsForDataScientistsAndUnknownJobsAre404() throws Exception {
        mvc.perform(get("/api/v1/ds/models/uploads/does-not-exist").header("Authorization", scientistToken()))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/ds/models/uploads/does-not-exist").header("Authorization", adminToken()))
                .andExpect(status().isForbidden());
        mvc.perform(multipart("/api/v1/ds/models/uploads")
                        .file(new MockMultipartFile("file", "x.zip", "application/zip", new byte[] {1}))
                        .header("Authorization", adminToken()))
                .andExpect(status().isForbidden());
    }

    private JsonNode poll(String id, String token) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(60);
        while (true) {
            JsonNode job = read(mvc.perform(get("/api/v1/ds/models/uploads/" + id).header("Authorization", token))
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
            if (Set.of("DONE", "FAILED").contains(job.get("status").asString()) || System.nanoTime() > deadline) {
                return job;
            }
            Thread.sleep(50);
        }
    }
}
