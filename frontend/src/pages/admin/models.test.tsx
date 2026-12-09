import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import type { ActivationRow, EvaluationSnapshot, ModelSummary, TestSetSummary } from "../../lib/types";
import { ModelsPage } from "./ModelsPage";

function model(id: number, code: string, active: boolean, evaluation: EvaluationSnapshot | null = null): ModelSummary {
  return {
    id, code, active, evaluation, algorithm: "RandomForestRegressor", family: "RANDOM_FOREST", status: "EVALUATED",
    statusReason: null, features: [], dataVersion: "d", pipelineVersion: "p", uploadedBy: "scientist",
    uploadedAt: "2026-10-13T00:00:00Z",
  };
}

function activation(id: number, previousCode: string | null, newCode: string): ActivationRow {
  return { id, action: "ACTIVATE", previousCode, newCode, performedBy: "admin", performedAt: "2026-10-13T00:00:00Z" };
}

function snapshot(testSetId: number, sampleCount: number, mae: number): EvaluationSnapshot {
  return {
    testSetId, testSetCode: "test-hcm", testSetVersion: testSetId, mae, rmse: 2.1, r2: 0.9, sampleCount,
    finishedAt: "2026-10-13T00:00:00Z",
  };
}

const CURRENT_V2 = { id: 2, code: "test-hcm", version: 2, rowCount: 999, current: true } as TestSetSummary;

/** Answers by method and path from the server state at the time of the call. */
function serve(answer: (method: string, path: string) => { status?: number; body: unknown }) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const { status, body } = answer(init?.method ?? "GET", String(input));
    return new Response(JSON.stringify(body), { status: status ?? 200 });
  });
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ModelsPage /></QueryClientProvider>);
  return client;
}

describe("UC-09 rollback while another Admin is working (R2)", () => {
  afterEach(() => vi.useRealTimers());

  it("follows the history to the version a rollback restores and sends the history it showed", async () => {
    let changed = false;
    const fetchMock = serve((method, path) => {
      if (path === "/api/v1/models") {
        return { body: [model(1, "rf-A", false), model(2, "rf-B", !changed), model(3, "rf-C", changed)] };
      }
      if (path === "/api/v1/models/activations") {
        return { body: [changed ? activation(3, "rf-B", "rf-C") : activation(2, "rf-A", "rf-B")] };
      }
      if (method === "POST") return { body: model(2, "rf-B", true) };
      return { body: null };
    });
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const client = renderPage();
    await screen.findByRole("button", { name: "Khôi phục phiên bản trước (rf-A)" });

    changed = true; // a second Admin activates rf-C
    await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
    expect(client.getQueryData<ModelSummary[]>(["models"])?.find((m) => m.active)?.code).toBe("rf-C");
    fireEvent.click(await screen.findByRole("button", { name: "Khôi phục phiên bản trước (rf-B)" }));

    const dialog = await screen.findByRole("dialog", { name: "Khôi phục rf-B?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Khôi phục rf-B" }));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/admin/models/rollback?expectedActivationId=3", expect.objectContaining({ method: "POST" })));
  });

  it("explains a refusal when the history changed after the dialog opened", async () => {
    serve((method, path) => {
      if (path === "/api/v1/models") return { body: [model(1, "rf-A", false), model(2, "rf-B", true)] };
      if (path === "/api/v1/models/activations") return { body: [activation(2, "rf-A", "rf-B")] };
      if (method === "POST") {
        return {
          status: 409,
          body: { code: "CONFLICT", message: "Lịch sử kích hoạt vừa thay đổi bởi thao tác khác; xem lại phiên bản sẽ được khôi phục rồi xác nhận lại", errors: [] },
        };
      }
      return { body: null };
    });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Khôi phục phiên bản trước (rf-A)" }));
    const dialog = await screen.findByRole("dialog", { name: "Khôi phục rf-A?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Khôi phục rf-A" }));
    expect(await within(dialog).findByText(/Lịch sử kích hoạt vừa thay đổi bởi thao tác khác/)).toBeInTheDocument();
  });
});

describe("UC-09 step 2: metrics shown with the test set version that produced them (R1)", () => {
  it("labels an older result as such while the current version is still being evaluated", async () => {
    serve((_method, path) => {
      if (path === "/api/v1/models") {
        return { body: [model(1, "rf-1", true, snapshot(1, 50, 1.4)), model(2, "rf-2", false, snapshot(1, 50, 1.2))] };
      }
      if (path === "/api/v1/models/activations") return { body: [activation(1, null, "rf-1")] };
      return { body: CURRENT_V2 };
    });
    renderPage();
    fireEvent.click((await screen.findAllByRole("button", { name: "Kích hoạt" }))[0]);
    const dialog = await screen.findByRole("dialog", { name: "Kích hoạt rf-2?" });

    expect(within(dialog).getByText("Bộ test test-hcm · v1 · 50 mẫu")).toBeInTheDocument();
    expect(within(dialog).getByText("Kết quả trên phiên bản bộ test cũ")).toBeInTheDocument();
    expect(within(dialog).getByRole("columnheader", { name: "Đang dùng · rf-1" })).toBeInTheDocument();
  });

  it("does not set results of two test set versions side by side", async () => {
    serve((_method, path) => {
      if (path === "/api/v1/models") {
        return { body: [model(1, "rf-1", true, snapshot(2, 999, 1.4)), model(2, "rf-2", false, snapshot(1, 50, 1.2))] };
      }
      if (path === "/api/v1/models/activations") return { body: [activation(1, null, "rf-1")] };
      return { body: CURRENT_V2 };
    });
    renderPage();
    fireEvent.click((await screen.findAllByRole("button", { name: "Kích hoạt" }))[0]);
    const dialog = await screen.findByRole("dialog", { name: "Kích hoạt rf-2?" });

    expect(within(dialog).getByText("Bộ test test-hcm · v1 · 50 mẫu")).toBeInTheDocument();
    expect(within(dialog).queryByRole("columnheader", { name: "Đang dùng · rf-1" })).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Đang dùng · rf-1: MAE 1\.40 phút trên bộ test test-hcm · v2 · 999 mẫu/))
      .toBeInTheDocument();
  });
});

describe("Figma 75-345: an activation whose trial run fails", () => {
  it("says nothing changed, keeps the active version and offers only the way back", async () => {
    serve((method, path) => {
      if (path === "/api/v1/models") {
        return { body: [model(1, "rf-1", true, snapshot(2, 999, 1.4)), model(2, "rf-2", false, snapshot(2, 999, 1.2))] };
      }
      if (path === "/api/v1/models/activations") return { body: [activation(1, null, "rf-1")] };
      if (method === "POST") {
        return {
          status: 422,
          body: { code: "VALIDATION", message: "Nạp hoặc chạy thử lỗi, giữ phiên bản đang kích hoạt",
            errors: [{ field: "model", message: "3/50 mẫu trả NaN" }] },
        };
      }
      return { body: CURRENT_V2 };
    });
    renderPage();
    fireEvent.click((await screen.findAllByRole("button", { name: "Kích hoạt" }))[0]);
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Kích hoạt rf-2?" }))
      .getByRole("button", { name: "Kích hoạt rf-2" }));

    const failed = await screen.findByRole("dialog", { name: "Không kích hoạt được rf-2" });
    expect(within(failed).getByText("Chạy thử rf-2 trên dữ liệu mẫu bị lỗi nên chưa kích hoạt. "
      + "rf-1 vẫn đang phục vụ, không có thay đổi nào được áp dụng.")).toBeInTheDocument();
    expect(within(failed).getByText("3/50 mẫu trả NaN")).toBeInTheDocument();
    fireEvent.click(within(failed).getByRole("button", { name: "Về danh sách phiên bản" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
