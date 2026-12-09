package vn.hcmut.smartbus.model;

import java.io.IOException;
import java.net.URI;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import vn.hcmut.smartbus.evaluation.EvaluationDtos.JobRow;
import vn.hcmut.smartbus.model.ModelDtos.ActivationRow;
import vn.hcmut.smartbus.model.ModelDtos.ImportResult;
import vn.hcmut.smartbus.model.ModelDtos.ModelDetail;
import vn.hcmut.smartbus.model.ModelDtos.ModelSummary;
import vn.hcmut.smartbus.model.ModelDtos.UploadJob;

/**
 * /api/v1/models — read by Admin and Data Scientist; /api/v1/ds/models — upload (Data Scientist);
 * /api/v1/admin/models — activation and rollback (Admin). Role checks live in SecurityConfig.
 */
@RestController
public class ModelController {

    private final ModelService models;
    private final ModelUploadJobs uploads;

    public ModelController(ModelService models, ModelUploadJobs uploads) {
        this.models = models;
        this.uploads = uploads;
    }

    @GetMapping("/api/v1/models")
    public List<ModelSummary> list() {
        return models.list();
    }

    @GetMapping("/api/v1/models/{modelId}")
    public ModelDetail detail(@PathVariable long modelId) {
        return models.detail(modelId);
    }

    @GetMapping("/api/v1/models/{modelId}/evaluations")
    public List<JobRow> evaluations(@PathVariable long modelId) {
        return models.evaluationsOf(modelId);
    }

    @GetMapping("/api/v1/models/activations")
    public List<ActivationRow> history() {
        return models.history();
    }

    /**
     * UC-07 as a background job (used by the web console): 202 with the queued job, 429 when the queue is full.
     * Poll {@code GET /api/v1/ds/models/uploads/{id}} until the status is DONE (result) or FAILED (error).
     */
    @PostMapping("/api/v1/ds/models/uploads")
    public ResponseEntity<UploadJob> queueUpload(@RequestParam("file") MultipartFile file,
            @AuthenticationPrincipal Jwt jwt) throws IOException {
        UploadJob job = uploads.submit(file.getOriginalFilename(), file.getBytes(), jwt.getSubject());
        return ResponseEntity.accepted().location(URI.create("/api/v1/ds/models/uploads/" + job.id())).body(job);
    }

    @GetMapping("/api/v1/ds/models/uploads/{jobId}")
    public UploadJob uploadJob(@PathVariable String jobId, @AuthenticationPrincipal Jwt jwt) {
        return uploads.get(jobId, jwt.getSubject());
    }

    /**
     * UC-07 synchronous (API clients and tests): 201 with the stored model, or 422 listing the failed FR-11 checks
     * (nothing stored). A large package can keep the request open for minutes; the web console uses the job API.
     */
    @PostMapping("/api/v1/ds/models")
    public ResponseEntity<ImportResult> upload(@RequestParam("file") MultipartFile file, @AuthenticationPrincipal Jwt jwt)
            throws IOException {
        ImportResult result = models.upload(file.getOriginalFilename(), file.getBytes(), jwt.getSubject());
        return ResponseEntity.status(result.accepted() ? HttpStatus.CREATED : HttpStatus.UNPROCESSABLE_CONTENT)
                .body(result);
    }

    /** {@code expectedActivationId}: latest activation the Admin saw (0: none); 409 if the history changed since. */
    @PostMapping("/api/v1/admin/models/{modelId}/activate")
    public ModelSummary activate(@PathVariable long modelId, @RequestParam(required = false) Long expectedActivationId,
            @RequestParam(required = false) String reason, @AuthenticationPrincipal Jwt jwt) {
        return models.activate(modelId, jwt.getSubject(), expectedActivationId, reason);
    }

    @PostMapping("/api/v1/admin/models/rollback")
    public ModelSummary rollback(@RequestParam(required = false) Long expectedActivationId,
            @RequestParam(required = false) String reason, @AuthenticationPrincipal Jwt jwt) {
        return models.rollback(jwt.getSubject(), expectedActivationId, reason);
    }
}
