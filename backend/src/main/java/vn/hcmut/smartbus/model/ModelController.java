package vn.hcmut.smartbus.model;

import java.io.IOException;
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

/**
 * /api/v1/models — read by Admin and Data Scientist; /api/v1/ds/models — upload (Data Scientist);
 * /api/v1/admin/models — activation and rollback (Admin). Role checks live in SecurityConfig.
 */
@RestController
public class ModelController {

    private final ModelService models;

    public ModelController(ModelService models) {
        this.models = models;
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

    /** UC-07: 201 with the stored model, or 422 listing the failed FR-11 checks (nothing stored). */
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
