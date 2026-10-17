package vn.hcmut.smartbus.common;

import java.util.List;

/** Error body for every non-2xx API response. */
public record ApiError(String code, String message, List<FieldIssue> errors) {

    /** FR-13: text shown whenever an action is outside the caller's role. */
    public static final String FORBIDDEN_MESSAGE = "Không có quyền thực hiện";

    public static ApiError of(String code, String message) {
        return new ApiError(code, message, List.of());
    }
}
