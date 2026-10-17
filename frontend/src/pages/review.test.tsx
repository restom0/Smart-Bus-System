import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";

import { MapErrorBoundary } from "../components/TransitMap";
import { pollInterval } from "../lib/adminQueries";
import type { Comparison, JobRow, RouteDetail, TestSetSummary } from "../lib/types";
import { ResultsPage } from "./ds/ResultsPage";
import { RouteDetailPage } from "./public/RouteDetailPage";

// Leaflet does not run in jsdom; the panels next to the map are what these tests look at.
vi.mock("../components/TransitMap", async (original) => ({
  ...(await original<typeof import("../components/TransitMap")>()),
  TransitMap: () => null,
}));

/** Answers fetch calls by path; an entry with a status of 400 or more is an API error. */
function serve(routes: Record<string, { status?: number; body: unknown }>) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const path = String(input);
    const answer = routes[path];
    if (!answer) throw new Error(`Unexpected request ${path}`);
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  });
}

function renderAt(path: string, routePath: string, element: ReactNode) {
  const router = createMemoryRouter([{ path: routePath, element }], { initialEntries: [path] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const TEST_SET: TestSetSummary = {
  id: 1, code: "test-hcm", version: 1, label: "test-hcm v1", source: "pipeline", fileName: "test.csv", rowCount: 400,
  tripCount: 20, routeCount: 3, timeFrom: null, timeTo: null, current: true, evaluationCount: 2, createdBy: "admin",
  createdAt: "2026-10-12T08:00:00Z",
};

function job(id: number, testSetVersion: number, status: JobRow["status"], message: string | null): JobRow {
  return {
    id, modelId: 7, modelCode: "rf-v1", algorithm: "RandomForestRegressor", family: "RANDOM_FOREST",
    testSetId: testSetVersion, testSetCode: "test-hcm", testSetVersion, testSetLabel: `test-hcm v${testSetVersion}`,
    status, trigger: testSetVersion === 1 ? "MODEL_UPLOADED" : "TEST_SET_CURRENT", sampleCount: status === "SUCCEEDED" ? 400 : null,
    failedSampleCount: null, mae: status === "SUCCEEDED" ? 1.25 : null, rmse: status === "SUCCEEDED" ? 2.5 : null,
    r2: status === "SUCCEEDED" ? 0.98 : null, message, createdAt: "2026-10-12T08:00:00Z",
    finishedAt: "2026-10-12T08:01:00Z",
  };
}

describe("UC-12 step 4: a Data Scientist opens every evaluation run of one model", () => {
  it("lists test set version, samples, metrics and the reason of a failed run", async () => {
    const comparison: Comparison = {
      testSet: TEST_SET, baselineCount: 0, complete: false, note: "Chưa đủ baseline: cần 3 thuật toán khác nhau, hiện có 0",
      rows: [{ modelId: 7, modelCode: "rf-v1", algorithm: "RandomForestRegressor", family: "RANDOM_FOREST", mae: 1.25,
        rmse: 2.5, r2: 0.98, sampleCount: 400, bestMae: true, finishedAt: "2026-10-12T08:01:00Z" }],
    };
    serve({
      "/api/v1/evaluations/test-sets/current": { body: TEST_SET },
      "/api/v1/evaluations/test-sets": { body: [TEST_SET] },
      "/api/v1/evaluations/jobs?limit=20": { body: [job(11, 1, "SUCCEEDED", null)] },
      "/api/v1/evaluations/comparison?testSetId=1": { body: comparison },
      "/api/v1/models/7/evaluations": {
        body: [job(12, 2, "FAILED", "Gói thiếu danh sách chuyến train/validation"), job(11, 1, "SUCCEEDED", null)],
      },
    });
    renderAt("/ds/results", "/ds/results", <ResultsPage />);

    fireEvent.click((await screen.findAllByRole("button", { name: "Các lần đánh giá" }))[0]);
    const dialog = await screen.findByRole("dialog", { name: "Các lần đánh giá · rf-v1" });
    expect(await within(dialog).findAllByText("test-hcm · v2")).not.toHaveLength(0);
    expect(within(dialog).getAllByText("test-hcm · v1")).not.toHaveLength(0);
    expect(within(dialog).getAllByText("Gói thiếu danh sách chuyến train/validation")).not.toHaveLength(0);
    expect(within(dialog).getAllByText("1.25")).not.toHaveLength(0);
  });
});

describe("BR-07: failures are reported, never shown as empty data", () => {
  it("says the vehicles could not be loaded instead of 'no vehicles'", async () => {
    const route: RouteDetail = {
      id: 5, code: "05", name: "Bến xe Chợ Lớn - Biên Hòa", routeType: null, operatorName: null, ticketPrice: null,
      distanceM: null, tripMinutes: null, headway: null, operatingStart: "05:00", operatingEnd: "20:00", color: null,
      directions: [{ direction: 0, label: "Lượt đi", fromName: "Chợ Lớn", toName: "Biên Hòa", path: "", departures: [],
        stops: [{ seq: 1, stationId: 1, name: "Chợ Lớn", lat: 10.75, lng: 106.65, distanceM: 0 }] }],
    };
    serve({
      "/api/v1/routes/5": { body: route },
      "/api/v1/routes/5/vehicles?direction=0": {
        status: 503, body: { code: "UNAVAILABLE", message: "Không lấy được danh sách xe", errors: [] },
      },
    });
    renderAt("/routes/5", "/routes/:routeId", <RouteDetailPage />);

    expect(await screen.findByText("Không lấy được danh sách xe")).toBeInTheDocument();
    expect(screen.queryByText("Hiện không có xe đang chạy ở chiều này.")).not.toBeInTheDocument();
  });

  it("keeps the page when the map cannot load", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    function Broken(): ReactNode {
      throw new Error("chunk failed");
    }
    render(<MapErrorBoundary><Broken /></MapErrorBoundary>);
    expect(screen.getByRole("alert")).toHaveTextContent("Không tải được bản đồ");
    expect(screen.getByRole("button", { name: "Tải lại trang" })).toBeInTheDocument();
  });
});

describe("results seen from two sessions", () => {
  it("keep polling slowly after every job has finished, so new uploads still appear", () => {
    expect(pollInterval(true)).toBeLessThan(pollInterval(false));
    expect(pollInterval(false)).toBeGreaterThan(0);
  });
});
