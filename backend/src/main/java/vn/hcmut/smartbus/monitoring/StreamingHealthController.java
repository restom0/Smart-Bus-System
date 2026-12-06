package vn.hcmut.smartbus.monitoring;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import vn.hcmut.smartbus.monitoring.StreamingHealthService.StreamingHealthSnapshot;

/** Read-only streaming telemetry and prediction drift monitor for Admin and Data Scientist consoles (C4 / P1-7). */
@RestController
public class StreamingHealthController {

    private final StreamingHealthService service;

    public StreamingHealthController(StreamingHealthService service) {
        this.service = service;
    }

    @GetMapping({"/api/v1/admin/streaming-health", "/api/v1/ds/streaming-health"})
    public StreamingHealthSnapshot health() {
        return service.currentHealth();
    }
}
