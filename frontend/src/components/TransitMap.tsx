import { Component, lazy, Suspense, type ReactNode } from "react";

import type { TransitMapProps } from "./TransitMapView";

export type { MapStation, MapVehicle, TransitMapProps } from "./TransitMapView";

// Leaflet is loaded in its own chunk so the side panel renders before the map library arrives.
const TransitMapView = lazy(() => import("./TransitMapView").then((module) => ({ default: module.TransitMapView })));

const FRAME = { width: "100%", height: "100%", minHeight: 280, background: "#e9eef2" } as const;

export function TransitMap(props: TransitMapProps) {
  return (
    <MapErrorBoundary>
      <Suspense fallback={<div role="status" aria-label="Đang tải bản đồ" style={FRAME} />}>
        <TransitMapView {...props} />
      </Suspense>
    </MapErrorBoundary>
  );
}

/**
 * BR-07: when the map code cannot load or the map crashes, the map area says so and the side panel keeps working,
 * instead of the whole page going blank. A failed chunk stays failed until the page is loaded again.
 */
export class MapErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" style={{ ...FRAME, display: "flex", flexDirection: "column", alignItems: "center",
        justifyContent: "center", gap: 12, padding: 24, textAlign: "center" }}>
        <strong>Không tải được bản đồ</strong>
        <span style={{ color: "var(--muted)", fontSize: 14 }}>Thông tin tuyến, trạm và dự đoán vẫn hiển thị ở bảng bên cạnh.</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.location.reload()}>
          Tải lại trang
        </button>
      </div>
    );
  }
}
