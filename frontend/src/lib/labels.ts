import type { JobStatus, ModelStatus, ModelSummary, ModelUploadJob } from "./types";

export const JOB_STATUS: Record<JobStatus, { label: string; tone: string }> = {
  QUEUED: { label: "Chờ đánh giá", tone: "badge-warn" },
  RUNNING: { label: "Đang đánh giá", tone: "badge-warn" },
  SUCCEEDED: { label: "Đã đánh giá", tone: "badge-info" },
  FAILED: { label: "Lỗi", tone: "badge-bad" },
};

const MODEL_STATUS: Record<ModelStatus, { label: string; tone: string }> = {
  PENDING_EVALUATION: { label: "Chờ đánh giá", tone: "badge-warn" },
  EVALUATED: { label: "Đã đánh giá", tone: "badge-info" },
  EVALUATION_FAILED: { label: "Đánh giá lỗi", tone: "badge-bad" },
};

export function modelState(model: Pick<ModelSummary, "active" | "status">): { label: string; tone: string } {
  return model.active ? { label: "Đang kích hoạt", tone: "badge-ok" } : MODEL_STATUS[model.status];
}

/** What the server is doing with the package right now (job stages, UC-07). */
export function uploadStageLabel(fileName: string, job: ModelUploadJob | null): string {
  if (!job) return `Đang tải lên ${fileName}`;
  switch (job.status) {
    case "QUEUED":
      return job.ahead ? `${fileName} đang chờ kiểm tra (${job.ahead} gói phía trước)` : `${fileName} đang chờ kiểm tra`;
    case "CHECKING":
      return `Đang kiểm tra ${fileName}: metadata, cấu trúc ONNX, chạy thử model trên mẫu chuẩn`;
    case "SAVING":
      return `Gói hợp lệ, đang lưu ${fileName} và xếp lịch đánh giá`;
    default:
      return `Đang hoàn tất ${fileName}`;
  }
}
