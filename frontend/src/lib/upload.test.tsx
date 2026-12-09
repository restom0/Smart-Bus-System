import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";

import { UPLOAD_POLL_MS, useUploadModel } from "./adminQueries";
import { uploadStageLabel } from "./labels";
import type { ModelImportResult, ModelUploadJob } from "./types";

const RESULT: ModelImportResult = {
  fileName: "rf.zip", sizeBytes: 3, accepted: false, evaluationNote: null, model: null,
  checks: [{ label: "Đơn vị đầu ra", passed: false, detail: "Đơn vị phải là phút" }],
};

function job(status: ModelUploadJob["status"], extra: Partial<ModelUploadJob> = {}): ModelUploadJob {
  return { id: "j-1", fileName: "rf.zip", sizeBytes: 3, status, ahead: null, queuedAt: "2026-12-09T00:00:00Z",
    startedAt: null, finishedAt: null, result: null, error: null, ...extra };
}

/** fetch answers in order; each entry is [status, body]. */
function serve(responses: [number, unknown][]) {
  const calls: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    calls.push(`${init?.method ?? "GET"} ${String(input)}`);
    const [status, body] = responses.shift() ?? [500, { message: "unexpected call" }];
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  });
  return calls;
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const file = () => new File([new Uint8Array([1, 2, 3])], "rf.zip", { type: "application/zip" });

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("useUploadModel (background job)", () => {
  it("queues the package, polls the job and returns its result", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = serve([
      [202, job("QUEUED", { ahead: 1 })],
      [200, job("CHECKING")],
      [200, job("DONE", { result: RESULT })],
    ]);
    const { result } = renderHook(() => useUploadModel(), { wrapper });

    act(() => result.current.mutate(file()));
    await waitFor(() => expect(result.current.job?.status).toBe("QUEUED"));
    await act(() => vi.advanceTimersByTimeAsync(UPLOAD_POLL_MS));
    await waitFor(() => expect(result.current.job?.status).toBe("CHECKING"));
    await act(() => vi.advanceTimersByTimeAsync(UPLOAD_POLL_MS));

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(RESULT);
    expect(calls).toEqual([
      "POST /api/v1/ds/models/uploads",
      "GET /api/v1/ds/models/uploads/j-1",
      "GET /api/v1/ds/models/uploads/j-1",
    ]);
  });

  it("reports a failed job with the server message", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve([[202, job("CHECKING")], [200, job("FAILED", { error: "Lỗi máy chủ khi kiểm tra" })]]);
    const { result } = renderHook(() => useUploadModel(), { wrapper });

    act(() => result.current.mutate(file()));
    await act(() => vi.advanceTimersByTimeAsync(UPLOAD_POLL_MS));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe("Lỗi máy chủ khi kiểm tra");
  });

  it("rides out a short network blip but stops on 404 (job gone)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve([
      [202, job("CHECKING")],
      [502, { message: "Bad gateway" }],
      [404, { message: "Không tìm thấy tác vụ nhập gói" }],
    ]);
    const { result } = renderHook(() => useUploadModel(), { wrapper });

    act(() => result.current.mutate(file()));
    await act(() => vi.advanceTimersByTimeAsync(UPLOAD_POLL_MS));
    await act(() => vi.advanceTimersByTimeAsync(UPLOAD_POLL_MS));

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe("Không tìm thấy tác vụ nhập gói");
  });
});

describe("uploadStageLabel", () => {
  it("names the stage the server is in", () => {
    expect(uploadStageLabel("rf.zip", null)).toBe("Đang tải lên rf.zip");
    expect(uploadStageLabel("rf.zip", job("QUEUED", { ahead: 2 }))).toBe("rf.zip đang chờ kiểm tra (2 gói phía trước)");
    expect(uploadStageLabel("rf.zip", job("QUEUED", { ahead: 0 }))).toBe("rf.zip đang chờ kiểm tra");
    expect(uploadStageLabel("rf.zip", job("CHECKING"))).toContain("chạy thử model");
    expect(uploadStageLabel("rf.zip", job("SAVING"))).toBe("Gói hợp lệ, đang lưu rf.zip và xếp lịch đánh giá");
  });
});
