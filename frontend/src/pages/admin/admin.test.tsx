import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";

import type { AdminStationRow, ImportDetail, ImportRow, RecordError } from "../../lib/types";
import { DataPage } from "./DataPage";
import { ImportsPage } from "./ImportsPage";
import { StationEditorPage } from "./StationEditorPage";

/** Answers fetch calls by path; an entry with a status of 400 or more is an API error. */
function serve(routes: Record<string, { status?: number; body: unknown }>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const path = String(input);
    const answer = routes[path];
    if (!answer) throw new Error(`Unexpected request ${path}`);
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  });
}

function renderAt(path: string, routePath: string, element: ReactNode) {
  const router = createMemoryRouter([
    { path: routePath, element },
    { path: "/admin/stations/new", element: <StationEditorPage /> },
  ], { initialEntries: [path] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("FR-07: station code", () => {
  it("lists stations by code and keeps the form with the reason when the code is taken", async () => {
    const station: AdminStationRow = {
      id: 1, code: "Q6 095", name: "Chu Văn An", address: "27, Tháp Mười, Quận 6", lat: 10.750232, lng: 106.652554,
      status: "ACTIVE", updatedAt: "2026-10-12T08:00:00Z", routeCodes: ["01"],
    };
    const fetchMock = serve({
      "/api/v1/admin/stations?q=": { body: [station] },
      "/api/v1/admin/stations": {
        status: 422,
        body: {
          code: "VALIDATION_FAILED", message: "Dữ liệu chưa hợp lệ, trạm chưa được lưu",
          errors: [{ field: "code", message: "Mã trạm \"q6 095\" đã tồn tại" }],
        },
      },
    });
    renderAt("/admin/data?tab=stations", "/admin/data", <DataPage />);
    expect(await screen.findAllByText("Q6 095")).not.toHaveLength(0);

    fireEvent.click(screen.getByRole("link", { name: "Thêm trạm" }));
    const code = await screen.findByLabelText("Mã trạm");
    fireEvent.change(code, { target: { value: "q6 095" } });
    fireEvent.change(screen.getByLabelText("Tên trạm"), { target: { value: "Trạm mới" } });
    fireEvent.change(screen.getByLabelText("Vĩ độ"), { target: { value: "10.75" } });
    fireEvent.change(screen.getByLabelText("Kinh độ"), { target: { value: "106.65" } });
    fireEvent.click(screen.getByRole("button", { name: "Lưu trạm" }));

    expect(await screen.findByText("Mã trạm \"q6 095\" đã tồn tại")).toBeInTheDocument();
    expect(code).toHaveAttribute("aria-invalid", "true");
    expect(code).toHaveValue("q6 095");
    const saved = fetchMock.mock.calls.find(([input]) => String(input) === "/api/v1/admin/stations");
    expect(JSON.parse(String(saved?.[1]?.body))).toMatchObject({ code: "q6 095", name: "Trạm mới", lat: 10.75, lng: 106.65 });
  });
});

describe("FR-08: every rejected record of an import", () => {
  it("pages through all stored errors", async () => {
    const row: ImportRow = {
      id: 9, kind: "STATIONS_CSV", source: "stations.csv", startedAt: "2026-10-12T08:00:00Z",
      finishedAt: "2026-10-12T08:00:02Z", receivedCount: 5, errorCount: 5, status: "FAILED", testSetCode: null,
      testSetVersion: null, createdBy: "admin",
    };
    const error = (lineNo: number): RecordError => ({ lineNo, field: "code", message: `Mã trạm rỗng (${lineNo})` });
    const page = (index: number, errors: RecordError[]): ImportDetail =>
      ({ job: row, errors, page: index, pageSize: 2, storedErrors: 5 });
    serve({
      "/api/v1/admin/imports": { body: [row] },
      "/api/v1/admin/imports/9?page=0": { body: page(0, [error(2), error(3)]) },
      "/api/v1/admin/imports/9?page=1": { body: page(1, [error(4), error(5)]) },
    });
    renderAt("/admin/imports?id=9", "/admin/imports", <ImportsPage />);

    expect(await screen.findByText("Mã trạm rỗng (2)")).toBeInTheDocument();
    expect(screen.getByText("Lỗi 1–2 / 5")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Trang trước" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Trang sau" }));
    expect(await screen.findByText("Mã trạm rỗng (4)")).toBeInTheDocument();
    expect(screen.getByText("Lỗi 3–4 / 5")).toBeInTheDocument();
    expect(screen.queryByText("Mã trạm rỗng (2)")).not.toBeInTheDocument();
  });
});
