package vn.hcmut.smartbus.common;

import java.util.List;

import org.springframework.http.HttpStatus;

/** Business error rendered as {@link ApiError}; messages are user-facing Vietnamese text. */
public class ApiException extends RuntimeException {

    private final HttpStatus status;
    private final String code;
    private final List<FieldIssue> issues;

    public ApiException(HttpStatus status, String code, String message, List<FieldIssue> issues) {
        super(message);
        this.status = status;
        this.code = code;
        this.issues = List.copyOf(issues);
    }

    public static ApiException notFound(String message) {
        return new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", message, List.of());
    }

    public static ApiException conflict(String message) {
        return new ApiException(HttpStatus.CONFLICT, "CONFLICT", message, List.of());
    }

    public static ApiException badRequest(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "BAD_REQUEST", message, List.of());
    }

    public static ApiException invalid(String message, List<FieldIssue> issues) {
        return new ApiException(HttpStatus.UNPROCESSABLE_CONTENT, "VALIDATION_FAILED", message, issues);
    }

    public static ApiException forbidden() {
        return new ApiException(HttpStatus.FORBIDDEN, "FORBIDDEN", ApiError.FORBIDDEN_MESSAGE, List.of());
    }

    public HttpStatus status() {
        return status;
    }

    public String code() {
        return code;
    }

    public List<FieldIssue> issues() {
        return issues;
    }
}
