package vn.hcmut.smartbus.evaluation;

import java.io.IOException;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import vn.hcmut.smartbus.evaluation.EvaluationDtos.TestSetDetail;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.TestSetImportOutcome;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.TestSetSummary;

/** UC-11 (Admin only). Data Scientists get 403 "Không có quyền thực hiện" here (AC-24). */
@RestController
@RequestMapping("/api/v1/admin/test-sets")
public class AdminTestSetController {

    private final TestSetService testSets;

    public AdminTestSetController(TestSetService testSets) {
        this.testSets = testSets;
    }

    @GetMapping
    public List<TestSetSummary> list() {
        return testSets.list();
    }

    @GetMapping("/{testSetId}")
    public TestSetDetail detail(@PathVariable long testSetId) {
        return testSets.detail(testSetId);
    }

    @PostMapping
    public ResponseEntity<TestSetImportOutcome> importTestSet(@RequestParam("file") MultipartFile file,
            @RequestParam String code, @RequestParam Integer version, @RequestParam String source,
            @AuthenticationPrincipal Jwt jwt) throws IOException {
        TestSetImportOutcome outcome = testSets.importTestSet(code, version, source, file.getOriginalFilename(),
                file.getBytes(), jwt.getSubject());
        return ResponseEntity.status(outcome.accepted() ? HttpStatus.CREATED : HttpStatus.UNPROCESSABLE_CONTENT)
                .body(outcome);
    }

    @PostMapping("/{testSetId}/current")
    public TestSetSummary makeCurrent(@PathVariable long testSetId) {
        return testSets.makeCurrent(testSetId);
    }
}
