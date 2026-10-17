import type { JobStatus, ModelStatus, ModelSummary } from "./types";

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
