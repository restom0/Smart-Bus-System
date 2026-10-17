package vn.hcmut.smartbus.evaluation;

import java.util.List;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import vn.hcmut.smartbus.evaluation.EvaluationDtos.Comparison;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.JobRow;
import vn.hcmut.smartbus.evaluation.EvaluationDtos.TestSetSummary;

/** FR-12 results, readable by Admin and Data Scientist. */
@RestController
@RequestMapping("/api/v1/evaluations")
public class EvaluationController {

    private final EvaluationService evaluations;
    private final TestSetService testSets;

    public EvaluationController(EvaluationService evaluations, TestSetService testSets) {
        this.evaluations = evaluations;
        this.testSets = testSets;
    }

    @GetMapping("/comparison")
    public Comparison comparison(@RequestParam(required = false) Long testSetId) {
        return evaluations.comparison(testSetId);
    }

    @GetMapping("/jobs")
    public List<JobRow> jobs(@RequestParam(defaultValue = "50") int limit) {
        return evaluations.jobs(limit);
    }

    /** Test set versions for the result filter (read-only view of the Admin's data). */
    @GetMapping("/test-sets")
    public List<TestSetSummary> testSets() {
        return testSets.list();
    }

    @GetMapping("/test-sets/current")
    public TestSetSummary currentTestSet() {
        return testSets.current();
    }
}
