package vn.hcmut.smartbus.common;

/**
 * Fitting text into its varchar column. Values a person typed are checked and reported on their field instead;
 * these helpers are for text the system only records, such as an uploaded file name or a failure reason.
 */
public final class TextLimits {

    /** import_job.source, test_set.file_name, model_version.package_file_name. */
    public static final int FILE_NAME = 255;
    private static final String CUT = "…";

    private TextLimits() {
    }

    /** Characters as PostgreSQL counts them for varchar(n). */
    public static int length(String text) {
        return text.codePointCount(0, text.length());
    }

    /** {@code text} if it fits, otherwise its start and "…", {@code max} characters in all. */
    public static String clip(String text, int max) {
        if (text == null || length(text) <= max) {
            return text;
        }
        return text.substring(0, text.offsetByCodePoints(0, max - 1)) + CUT;
    }

    /** A file name that fits {@link #FILE_NAME}, keeping its extension; "(không tên)" when there is none. */
    public static String fileName(String name) {
        if (name == null || name.isBlank()) {
            return "(không tên)";
        }
        String trimmed = name.trim();
        if (length(trimmed) <= FILE_NAME) {
            return trimmed;
        }
        int dot = trimmed.lastIndexOf('.');
        String extension = dot > 0 && length(trimmed) - length(trimmed.substring(0, dot)) <= 16
                ? trimmed.substring(dot) : "";
        return clip(trimmed.substring(0, trimmed.length() - extension.length()), FILE_NAME - length(extension))
                + extension;
    }
}
