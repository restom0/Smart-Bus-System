import { fireEvent, render, screen } from "@testing-library/react";

import { relativeAge } from "../lib/format";
import { generateDepartureList } from "../pages/admin/RouteScheduleEditorPage";
import { MapSplit } from "./MapSplit";
import {
  CLUSTER_BELOW_ZOOM,
  clusterCellDeg,
  DEFAULT_ZOOM,
  filterStationsInBounds,
  VIEWPORT_PAD,
  formatMapEtaPill,
  MIN_ZOOM,
} from "./TransitMapView";
import { Estimate, SourceChip, StatusChip } from "./ui";

describe("Checklist A0/A2/A4/A6/A9 component checks", () => {
  it("renders Estimate with ± spread for Random Forest and hides ± for non-forest models (BR-09)", () => {
    const { rerender } = render(<Estimate state="MINUTES" minutes={4} plusMinusMinutes={2} eta="08:04" />);
    expect(screen.getByText("4 ± 2")).toBeInTheDocument();
    expect(screen.getByText("phút")).toBeInTheDocument();
    expect(screen.getByText("Đến 08:04")).toBeInTheDocument();

    rerender(<Estimate state="MINUTES" minutes={4} plusMinusMinutes={null} eta="08:04" />);
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.queryByText(/±/)).not.toBeInTheDocument();

    rerender(<Estimate state="ARRIVING" minutes={0} plusMinusMinutes={1} eta="08:00" />);
    expect(screen.getByText("Xe sắp đến")).toBeInTheDocument();
    expect(screen.queryByText("0 phút")).not.toBeInTheDocument();

    rerender(<Estimate state="UNAVAILABLE" minutes={null} plusMinusMinutes={null} eta={null} />);
    expect(screen.getByText("Chưa thể dự đoán")).toBeInTheDocument();
  });

  it("formats map vehicle ETA pills without 0 phút or ± N (BR-05, BR-09)", () => {
    expect(formatMapEtaPill("MINUTES", 4)).toBe("4 phút");
    expect(formatMapEtaPill("MINUTES", 0)).toBe("Xe sắp đến");
    expect(formatMapEtaPill("ARRIVING", 0)).toBe("Xe sắp đến");
    expect(formatMapEtaPill("UNAVAILABLE", null)).toBeNull();
  });

  it("formats relative freshness in seconds and minutes", () => {
    const now = Date.parse("2026-10-12T08:01:00Z");
    expect(relativeAge("2026-10-12T08:00:20Z", now)).toBe("40 giây trước");
    expect(relativeAge("2026-10-12T08:00:00Z", now)).toBe("1 phút trước");
    expect(relativeAge("2026-10-12T07:57:00Z", now)).toBe("4 phút trước");
  });

  it("renders exact BR-08 SourceChip labels and StatusChip variants", () => {
    render(
      <>
        <SourceChip kind="prediction" />
        <SourceChip kind="schedule" />
        <SourceChip kind="external" />
        <StatusChip variant="serving" />
        <StatusChip variant="best" />
        <StatusChip variant="error" />
      </>,
    );
    expect(screen.getByText("Dự đoán")).toBeInTheDocument();
    expect(screen.getByText("Lịch chạy")).toBeInTheDocument();
    expect(screen.getByText("ETA nguồn ngoài")).toBeInTheDocument();
    expect(screen.getByText("Đang phục vụ")).toBeInTheDocument();
    expect(screen.getByText("Tốt nhất")).toBeInTheDocument();
    expect(screen.getByText("Lỗi")).toBeInTheDocument();
  });

  it("cycles MapSplit bottom sheet snap points via keyboard and Escape", () => {
    render(<MapSplit label="Thông tin tuyến" panel={<p>Nội dung</p>} map={<div>Bản đồ</div>} />);
    const panel = screen.getByRole("region", { name: "Thông tin tuyến" });
    const handle = screen.getByRole("button", { name: /bảng thông tin tuyến/i });
    expect(panel).toHaveAttribute("data-snap", "half");

    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(panel).toHaveAttribute("data-snap", "full");
    expect(handle).toHaveAttribute("aria-expanded", "true");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(panel).toHaveAttribute("data-snap", "half");

    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(panel).toHaveAttribute("data-snap", "peek");
  });

  it("generates sorted departure times from first, last and headway", () => {
    expect(generateDepartureList("05:00", "06:00", 20)).toEqual(["05:00", "05:20", "05:40", "06:00"]);
    expect(generateDepartureList("06:00", "05:00", 15)).toEqual([]);
    expect(generateDepartureList("05:00", "06:00", 0)).toEqual([]);
    expect(generateDepartureList("invalid", "06:00", 15)).toEqual([]);
  });

  it("culls stations to viewport bounds and tightens default zoom aperture", () => {
    expect(DEFAULT_ZOOM).toBeGreaterThanOrEqual(16);
    expect(MIN_ZOOM).toBeGreaterThanOrEqual(11);
    // Zoom 15 must cluster: drawing every station there costs about 760 markers on a desktop viewport.
    expect(CLUSTER_BELOW_ZOOM).toBe(DEFAULT_ZOOM);
    expect(VIEWPORT_PAD).toBeLessThanOrEqual(0.1);
    expect(clusterCellDeg(11)).toBeGreaterThan(clusterCellDeg(12));
    expect(clusterCellDeg(12)).toBeGreaterThan(clusterCellDeg(13));
    expect(clusterCellDeg(13)).toBeGreaterThan(clusterCellDeg(14));

    const stations = [
      { id: 1, name: "Bến Thành", lat: 10.772, lng: 106.698 },
      { id: 2, name: "Thủ Đức", lat: 10.85, lng: 106.77 },
    ];
    const inView = filterStationsInBounds(stations, { south: 10.76, west: 106.69, north: 10.79, east: 106.71 });
    expect(inView.map((s) => s.id)).toEqual([1]);
  });
});
