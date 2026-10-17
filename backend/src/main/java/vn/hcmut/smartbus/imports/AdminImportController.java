package vn.hcmut.smartbus.imports;

import java.io.IOException;
import java.util.List;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/** UC-05 Theo dõi cập nhật dữ liệu (Admin only). */
@RestController
@RequestMapping("/api/v1/admin/imports")
public class AdminImportController {

    private final ImportService imports;

    public AdminImportController(ImportService imports) {
        this.imports = imports;
    }

    @GetMapping
    public List<ImportDtos.ImportRow> list() {
        return imports.list();
    }

    @GetMapping("/{importId}")
    public ImportDtos.ImportDetail detail(@PathVariable long importId, @RequestParam(defaultValue = "0") int page) {
        return imports.detail(importId, page);
    }

    @PostMapping("/stations")
    public ImportDtos.ImportRow importStations(@RequestParam("file") MultipartFile file, @AuthenticationPrincipal Jwt jwt)
            throws IOException {
        return imports.importStations(file.getOriginalFilename(), file.getBytes(), jwt.getSubject());
    }
}
