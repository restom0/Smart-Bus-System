import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";

import { currentEstimate, positionExpired } from "../../lib/live";
import type { StationArrivals } from "../../lib/types";
import { StationDetailPage } from "./StationDetailPage";

vi.mock("../../components/TransitMap", () => ({ TransitMap: () => null }));

afterEach(() => vi.useRealTimers());

it("keeps the date across midnight and expires only after the server deadline", () => {
  const now = Date.parse("2026-10-17T16:59:30Z"); // 23:59:30 in Vietnam
  const deadline = "2026-10-17T17:01:30Z";
  expect(currentEstimate("MINUTES", "2026-10-17T17:01:00Z", deadline, now))
    .toMatchObject({ state: "MINUTES", minutes: 2, eta: "00:01" });
  expect(positionExpired(deadline, Date.parse(deadline))).toBe(false);
  expect(positionExpired(deadline, Date.parse(deadline) + 1)).toBe(true);
  expect(currentEstimate("MINUTES", null, deadline, now).state).toBe("UNAVAILABLE");
  expect(currentEstimate("MINUTES", "2026-10-17T17:01:00Z", null, now).state).toBe("UNAVAILABLE");
});

it("counts down cached ETA offline, hides expired predictions, and recovers when fresh GPS arrives", async () => {
  vi.useFakeTimers();
  const start = Date.parse("2026-10-17T16:59:30Z");
  vi.setSystemTime(start);
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["station", 3], {
    id: 3, name: "Bưu điện Quận 5", address: "Châu Văn Liêm", lat: 10.75, lng: 106.66, routes: [],
  });
  client.setQueryData(["station-markers"], []);
  const payload: StationArrivals = {
    stationId: 3, generatedAt: new Date(start).toISOString(), modelAvailable: true,
    groups: [{ routeId: 1, routeCode: "01", routeName: "Bến Thành", direction: 0, directionLabel: "Lượt đi",
      headsign: "Bến Thành", nextScheduledDeparture: null, emptyMessage: null,
      arrivals: [{ plate: "50F-011.77", state: "MINUTES", minutes: 2, eta: "00:01",
        observedAt: new Date(start).toISOString(), etaAt: new Date(start + 90_000).toISOString(),
        validUntil: new Date(start + 120_000).toISOString(), source: "SIMULATED", reason: null }] }],
  };
  client.setQueryData(["station-arrivals", 3], payload);
  const router = createMemoryRouter([{ path: "/stations/:stationId", element: <StationDetailPage /> }],
    { initialEntries: ["/stations/3"] });
  const view = render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  expect(screen.getByText("Đến 00:01")).toBeInTheDocument();
  expect(screen.getByText("Dữ liệu mô phỏng")).toBeInTheDocument();
  expect(screen.getByText("Dự đoán")).toBeInTheDocument();

  await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
  expect(screen.getByText("Không kết nối được máy chủ")).toBeInTheDocument();
  expect(screen.getByText("Xe sắp đến")).toBeInTheDocument();
  expect(screen.getByText("Dự đoán")).toBeInTheDocument();
  expect(screen.getByText("Đến 00:01")).toBeInTheDocument();

  // A background tab can resume without any interval having fired in the meantime.
  vi.setSystemTime(start + 121_000);
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(screen.getByText("Dữ liệu xe chưa cập nhật")).toBeInTheDocument();
  expect(screen.queryByText("Xe sắp đến")).not.toBeInTheDocument();
  expect(screen.queryByText("Đến 00:01")).not.toBeInTheDocument();
  expect(screen.queryByText("Dự đoán")).not.toBeInTheDocument();

  const updated = structuredClone(payload);
  Object.assign(updated.groups[0].arrivals[0], {
    observedAt: new Date(Date.now()).toISOString(), validUntil: new Date(Date.now() + 120_000).toISOString(),
    etaAt: new Date(Date.now() + 300_000).toISOString(), source: "LIVE",
  });
  await act(async () => { client.setQueryData(["station-arrivals", 3], updated); await vi.advanceTimersByTimeAsync(1); });
  expect(screen.queryByText("Dữ liệu xe chưa cập nhật")).not.toBeInTheDocument();
  expect(screen.getByText("5")).toBeInTheDocument();
  expect(screen.getByText("GPS trực tiếp")).toBeInTheDocument();
  expect(screen.queryByText("Dữ liệu mô phỏng")).not.toBeInTheDocument();
  view.unmount();
  client.clear();
});
