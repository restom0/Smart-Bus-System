package vn.hcmut.smartbus.model;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import org.springframework.stereotype.Component;

import tools.jackson.databind.ObjectMapper;

import vn.hcmut.smartbus.common.TextLimits;
import vn.hcmut.smartbus.prediction.FeatureCatalog;
import vn.hcmut.smartbus.prediction.OnnxModel;

/**
 * FR-11 checks on an uploaded model package (zip with metadata.json, model.onnx and trips.txt). Every check is
 * reported so the Data Scientist sees exactly which condition failed.
 */
@Component
public class ModelPackageValidator {

    static final String CHECK_METADATA = "Đủ trường metadata bắt buộc";
    static final String CHECK_VERSION = "Mã phiên bản chưa tồn tại";
    static final String CHECK_TASK = "Loại bài toán regression, đơn vị đầu ra phút";
    static final String CHECK_FEATURES = "Mọi đặc trưng thuộc danh mục dịch vụ dự đoán hỗ trợ";
    static final String CHECK_ALGORITHM = "Thuật toán thuộc danh mục và khớp cấu trúc mô hình";
    static final String CHECK_TRIAL = "Chạy thử trên mẫu đầu vào chuẩn thành công";
    static final String CHECK_TRIPS = "Có danh sách chuyến train/validation";

    private static final long MAX_UNCOMPRESSED_BYTES = 300L * 1024 * 1024;
    private static final int MAX_ZIP_ENTRIES = 16;
    /** Column sizes of model_version (code, data_version, pipeline_version) and model_training_trip.trip_id. */
    private static final int MAX_VERSION = 64;
    private static final int MAX_DATA_VERSION = 128;
    private static final int MAX_PIPELINE_VERSION = 64;
    private static final int MAX_TRIP_ID = 128;

    private final ObjectMapper objectMapper;
    private final ModelVersionRepository models;

    public ModelPackageValidator(ObjectMapper objectMapper, ModelVersionRepository models) {
        this.objectMapper = objectMapper;
        this.models = models;
    }

    public Report validate(byte[] zip) {
        List<ModelDtos.Check> checks = new ArrayList<>();
        Map<String, byte[]> entries;
        try {
            entries = unzip(zip);
        } catch (IOException | IllegalStateException ex) {
            checks.add(fail(CHECK_METADATA, "File không phải gói .zip hợp lệ"));
            return new Report(checks, null, null, null, Set.of(), null);
        }
        byte[] metadataBytes = entries.get("metadata.json");
        ModelMetadata metadata = null;
        List<String> missing = new ArrayList<>();
        if (metadataBytes == null) {
            missing.add("metadata.json");
        } else {
            try {
                metadata = objectMapper.readValue(metadataBytes, ModelMetadata.class);
            } catch (RuntimeException ex) {
                checks.add(fail(CHECK_METADATA, "metadata.json không đọc được: " + ex.getMessage()));
                return new Report(checks, null, null, null, Set.of(), null);
            }
            if (metadata == null) {
                checks.add(fail(CHECK_METADATA, "metadata.json phải là một đối tượng JSON"));
                return new Report(checks, null, null, null, Set.of(), null);
            }
            if (blank(metadata.version())) missing.add("version");
            if (blank(metadata.algorithm())) missing.add("algorithm");
            if (blank(metadata.task())) missing.add("task");
            if (metadata.features() == null || metadata.features().isEmpty()) missing.add("features");
            if (blank(metadata.outputUnit())) missing.add("output_unit");
            if (blank(metadata.dataVersion())) missing.add("data_version");
            if (blank(metadata.pipelineVersion())) missing.add("pipeline_version");
            if (!entries.containsKey(metadata.modelFileOrDefault())) missing.add(metadata.modelFileOrDefault());
        }
        List<String> tooLong = new ArrayList<>();
        if (metadata != null) {
            tooLong(metadata.dataVersion(), "data_version", MAX_DATA_VERSION).ifPresent(tooLong::add);
            tooLong(metadata.pipelineVersion(), "pipeline_version", MAX_PIPELINE_VERSION).ifPresent(tooLong::add);
        }
        List<String> problems = new ArrayList<>();
        if (!missing.isEmpty()) {
            problems.add("Thiếu: " + String.join(", ", missing));
        }
        problems.addAll(tooLong);
        checks.add(problems.isEmpty() ? pass(CHECK_METADATA) : fail(CHECK_METADATA, String.join("; ", problems)));
        if (metadata == null) {
            return new Report(checks, null, null, null, Set.of(), null);
        }

        String version = trim(metadata.version());
        if (version.isEmpty()) {
            checks.add(fail(CHECK_VERSION, "Thiếu mã phiên bản"));
        } else if (TextLimits.length(version) > MAX_VERSION) {
            checks.add(fail(CHECK_VERSION, "Mã phiên bản tối đa " + MAX_VERSION + " ký tự"));
        } else if (models.existsByCodeIgnoreCase(version)) {
            checks.add(fail(CHECK_VERSION, "Mã phiên bản " + version + " đã tồn tại"));
        } else {
            checks.add(pass(CHECK_VERSION));
        }

        boolean regression = "regression".equalsIgnoreCase(trim(metadata.task()));
        boolean minutes = Set.of("minutes", "minute", "min", "phút").contains(trim(metadata.outputUnit()).toLowerCase());
        if (regression && minutes) {
            checks.add(pass(CHECK_TASK));
        } else {
            List<String> reasons = new ArrayList<>();
            if (!regression) reasons.add(blank(metadata.task()) ? "chưa khai báo loại bài toán, yêu cầu regression"
                    : "loại bài toán là " + trim(metadata.task()) + ", yêu cầu regression");
            if (!minutes) reasons.add(blank(metadata.outputUnit()) ? "chưa khai báo đơn vị đầu ra, yêu cầu phút"
                    : "đơn vị đầu ra là " + trim(metadata.outputUnit()) + ", yêu cầu phút");
            checks.add(fail(CHECK_TASK, capitalize(String.join("; ", reasons))));
        }

        List<String> features = metadata.features() == null ? List.of() : metadata.features();
        boolean unnamed = features.stream().anyMatch(ModelPackageValidator::blank);
        List<String> unsupported = features.stream()
                .filter(f -> !blank(f) && !FeatureCatalog.FEATURES.contains(f)).toList();
        boolean duplicated = new HashSet<>(features).size() != features.size();
        if (features.isEmpty()) {
            checks.add(fail(CHECK_FEATURES, "Danh sách đặc trưng rỗng"));
        } else if (unnamed) {
            checks.add(fail(CHECK_FEATURES, "Có đặc trưng không có tên"));
        } else if (!unsupported.isEmpty()) {
            checks.add(fail(CHECK_FEATURES, "Đặc trưng không thuộc danh mục: " + String.join(", ", unsupported)));
        } else if (duplicated) {
            checks.add(fail(CHECK_FEATURES, "Đặc trưng bị lặp"));
        } else {
            checks.add(pass(CHECK_FEATURES));
        }

        byte[] onnx = entries.get(metadata.modelFileOrDefault());
        ModelAlgorithm algorithm = ModelAlgorithm.of(metadata.algorithm()).orElse(null);
        checks.add(algorithmCheck(metadata, algorithm, onnx));

        boolean canTry = onnx != null && !unnamed && unsupported.isEmpty() && !features.isEmpty() && !duplicated;
        if (!canTry) {
            checks.add(fail(CHECK_TRIAL, "Chưa chạy thử vì gói chưa đạt các điều kiện trên"));
        } else {
            checks.add(trialRun(onnx, features));
        }

        Set<String> trips = new LinkedHashSet<>();
        byte[] tripsBytes = entries.get(metadata.tripsFileOrDefault());
        if (tripsBytes != null) {
            for (String line : new String(tripsBytes, StandardCharsets.UTF_8).split("\\R")) {
                if (!line.isBlank()) {
                    trips.add(line.trim());
                }
            }
        }
        checks.add(tripsCheck(metadata, tripsBytes, trips));
        return new Report(checks, metadata, new String(metadataBytes, StandardCharsets.UTF_8), onnx, trips, algorithm);
    }

    /**
     * The algorithm must be one the pipeline exports, a declared family must agree with it, and the ONNX graph must
     * have that algorithm's structure: renaming fields in metadata.json does not change what the model is.
     */
    private static ModelDtos.Check algorithmCheck(ModelMetadata metadata, ModelAlgorithm algorithm, byte[] onnx) {
        if (blank(metadata.algorithm())) {
            return fail(CHECK_ALGORITHM, "Thiếu tên thuật toán");
        }
        if (algorithm == null) {
            return fail(CHECK_ALGORITHM, "Thuật toán " + metadata.algorithm().trim() + " không thuộc danh mục: "
                    + ModelAlgorithm.catalogue());
        }
        if (!blank(metadata.family()) && declaredFamily(metadata.family()).filter(algorithm.family()::equals).isEmpty()) {
            return fail(CHECK_ALGORITHM, "family \"" + metadata.family().trim() + "\" không khớp thuật toán "
                    + algorithm.label());
        }
        if (onnx == null) {
            return fail(CHECK_ALGORITHM, "Chưa kiểm tra vì gói thiếu file mô hình");
        }
        try {
            return algorithm.structureProblem(OnnxStructure.parse(onnx))
                    .map(problem -> fail(CHECK_ALGORITHM, problem))
                    .orElseGet(() -> pass(CHECK_ALGORITHM));
        } catch (IllegalArgumentException ex) {
            return fail(CHECK_ALGORITHM, "Không đọc được cấu trúc ONNX: " + ex.getMessage());
        }
    }

    private static Optional<String> tooLong(String value, String field, int max) {
        return !blank(value) && TextLimits.length(value.trim()) > max
                ? Optional.of(field + " tối đa " + max + " ký tự") : Optional.empty();
    }

    private static Optional<ModelVersion.Family> declaredFamily(String family) {
        return switch (family.trim().toLowerCase(Locale.ROOT).replace(' ', '_')) {
            case "random_forest" -> Optional.of(ModelVersion.Family.RANDOM_FOREST);
            case "baseline" -> Optional.of(ModelVersion.Family.BASELINE);
            default -> Optional.empty();
        };
    }

    /**
     * FR-10, FR-14: without the train and validation trips the evaluation cannot show that the test set is separate
     * from them, so the manifest is required and, when the pipeline recorded its hash, must match it.
     */
    private static ModelDtos.Check tripsCheck(ModelMetadata metadata, byte[] file, Set<String> trips) {
        String name = metadata.tripsFileOrDefault();
        if (file == null) {
            return fail(CHECK_TRIPS, "Thiếu " + name
                    + ": cần danh sách chuyến train/validation để kiểm tra bộ test tách biệt");
        }
        if (trips.isEmpty()) {
            return fail(CHECK_TRIPS, name + " không có chuyến nào");
        }
        if (trips.stream().anyMatch(trip -> TextLimits.length(trip) > MAX_TRIP_ID)) {
            return fail(CHECK_TRIPS, name + " có mã chuyến dài hơn " + MAX_TRIP_ID + " ký tự");
        }
        if (!blank(metadata.tripsSha256()) && !metadata.tripsSha256().trim().equalsIgnoreCase(sha256(file))) {
            return fail(CHECK_TRIPS, name + " không khớp trips_sha256 trong metadata");
        }
        return pass(CHECK_TRIPS);
    }

    private static String sha256(byte[] content) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    /** Loads the model and runs it on {@link FeatureCatalog#STANDARD_SAMPLE}; every output must be a finite number. */
    public static ModelDtos.Check trialRun(byte[] onnx, List<String> features) {
        try (OnnxModel model = OnnxModel.load(onnx, features)) {
            float[][] rows = FeatureCatalog.STANDARD_SAMPLE.stream()
                    .map(sample -> FeatureCatalog.row(sample, features)).toArray(float[][]::new);
            float[] output = model.predict(rows);
            if (output.length != rows.length) {
                return fail(CHECK_TRIAL, "Mô hình trả " + output.length + " giá trị cho " + rows.length + " mẫu");
            }
            for (float value : output) {
                if (!Float.isFinite(value)) {
                    return fail(CHECK_TRIAL, "Mô hình trả giá trị không phải số hữu hạn");
                }
            }
            return pass(CHECK_TRIAL);
        } catch (Exception ex) {
            return fail(CHECK_TRIAL, "Chạy thử lỗi: " + ex.getMessage());
        }
    }

    private static Map<String, byte[]> unzip(byte[] zip) throws IOException {
        Map<String, byte[]> entries = new HashMap<>();
        long total = 0;
        int count = 0;
        try (ZipInputStream in = new ZipInputStream(new ByteArrayInputStream(zip))) {
            ZipEntry entry;
            boolean any = false;
            while ((entry = in.getNextEntry()) != null) {
                any = true;
                if (++count > MAX_ZIP_ENTRIES) {
                    throw new IllegalStateException("too many zip entries");
                }
                if (entry.isDirectory()) {
                    continue;
                }
                String normalized = entry.getName().replace('\\', '/');
                String baseName = normalized.substring(normalized.lastIndexOf('/') + 1);
                if (baseName.isEmpty() || baseName.startsWith("..") || entries.containsKey(baseName)) {
                    throw new IllegalStateException("invalid or duplicate zip entry: " + entry.getName());
                }
                byte[] content = readLimited(in, MAX_UNCOMPRESSED_BYTES - total);
                total += content.length;
                entries.put(baseName, content);
            }
            if (!any) {
                throw new IOException("empty zip");
            }
        }
        return entries;
    }

    private static byte[] readLimited(InputStream in, long limit) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[64 * 1024];
        long read = 0;
        int n;
        while ((n = in.read(buffer)) > 0) {
            read += n;
            if (read > limit) {
                throw new IllegalStateException("package too large");
            }
            out.write(buffer, 0, n);
        }
        return out.toByteArray();
    }

    private static ModelDtos.Check pass(String label) {
        return new ModelDtos.Check(label, true, null);
    }

    private static ModelDtos.Check fail(String label, String detail) {
        return new ModelDtos.Check(label, false, detail);
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private static String trim(String value) {
        return value == null ? "" : value.trim();
    }

    private static String capitalize(String text) {
        return text.isEmpty() ? text : Character.toUpperCase(text.charAt(0)) + text.substring(1);
    }

    public record Report(List<ModelDtos.Check> checks, ModelMetadata metadata, String metadataJson, byte[] onnx,
            Set<String> trainingTrips, ModelAlgorithm algorithm) {

        public boolean accepted() {
            return metadata != null && onnx != null && algorithm != null
                    && checks.stream().allMatch(ModelDtos.Check::passed);
        }
    }
}
