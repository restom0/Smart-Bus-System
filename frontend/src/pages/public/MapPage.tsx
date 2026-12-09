import { useCallback, useState } from "react";
import { Link } from "react-router";

import { Icon } from "../../components/Icon";
import { MapSplit } from "../../components/MapSplit";
import { TransitMap } from "../../components/TransitMap";
import { ErrorAlert, RouteBadge, Spinner } from "../../components/ui";
import { homeFor, useAuth } from "../../lib/auth";
import { currentEstimate, useNow } from "../../lib/live";
import { useStation, useStationArrivals, useStationMarkers } from "../../lib/queries";
import type { Arrival } from "../../lib/types";
import styles from "./public.module.css";
import { useStationRouteLine } from "./stationRouteLine";

/** FR-01: every active station on the map; picking one previews it. */
export function MapPage() {
  const { user } = useAuth();
  const markers = useStationMarkers();
  const [selected, setSelected] = useState<number | null>(null);
  const select = useCallback((id: number) => setSelected(id), []);
  const { path, routeStops } = useStationRouteLine(selected);

  return (
    <MapSplit
      label="Thông tin tra cứu"
      panel={
        <>
          <h1 className={styles.title}>Tra cứu xe buýt TP.HCM</h1>
          <div className={styles.quickGrid}>
            <Link to="/routes" className={styles.quick}>
              <Icon name="bus" size={24} />
              <strong>Tìm tuyến</strong>
              <span>Số hoặc tên tuyến</span>
            </Link>
            <Link to="/stations" className={styles.quick}>
              <Icon name="pin" size={24} />
              <strong>Tìm trạm</strong>
              <span>Tên trạm</span>
            </Link>
          </div>
          <ErrorAlert error={markers.error} onRetry={() => void markers.refetch()} />
          {selected !== null ? (
            <SelectedStation stationId={selected} />
          ) : (
            <p className={styles.small}>Chọn một trạm trên bản đồ để xem tuyến đi qua và xe sắp đến.</p>
          )}
          <div style={{ paddingTop: 4, fontSize: 12, color: "var(--muted)" }}>
            Bạn là quản trị viên?{" "}
            <Link to={user ? homeFor(user) : "/login"} style={{ fontWeight: 600, textDecoration: "none" }}>
              {user ? "Vào trang quản trị" : "Đăng nhập trang quản trị"}
            </Link>
          </div>
        </>
      }
      map={
        <TransitMap label="Bản đồ TP.HCM với các trạm xe buýt" stations={markers.data} selectedStationId={selected}
          path={path} routeStops={routeStops} onSelectStation={select} />
      }
    />
  );
}

function SelectedStation({ stationId }: { stationId: number }) {
  const station = useStation(stationId);
  const arrivals = useStationArrivals(stationId);
  const candidates = arrivals.data?.groups
    .flatMap((group) => group.arrivals.map((arrival) => ({ ...arrival, routeCode: group.routeCode }))) ?? [];
  // BR-07: loading and failures of the selected station are shown instead of an empty panel.
  if (station.isPending) return <Spinner label="Đang tải thông tin trạm" />;
  if (!station.data) return <ErrorAlert error={station.error ?? new Error("Không tải được thông tin trạm")} onRetry={() => void station.refetch()} />;
  const codes = [...new Set(station.data.routes.map((route) => route.code))];
  return (
    <div className={styles.selected}>
      <div className="spread" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
        <div className="stack" style={{ gap: 4, minWidth: 0 }}>
          <span className="eyebrow">Trạm đã chọn trên bản đồ</span>
          <h2 style={{ fontSize: 18, lineHeight: "24px", fontWeight: 700 }}>{station.data.name}</h2>
          {station.data.address && <span className={styles.small}>{station.data.address}</span>}
        </div>
        <div className="row" style={{ gap: 6, flexShrink: 0, justifyContent: "flex-end", maxWidth: "50%" }}>
          {codes.slice(0, 6).map((code) => <RouteBadge key={code} code={code} small />)}
        </div>
      </div>
      <ErrorAlert error={arrivals.error} onRetry={() => void arrivals.refetch()} />
      {candidates.length > 0 && <LiveStationNext candidates={candidates} />}
      <Link to={`/stations/${stationId}`} className="btn btn-primary btn-block" style={{ minHeight: 48, fontSize: 16 }}>
        Xem thông tin trạm
      </Link>
    </div>
  );
}

function LiveStationNext({ candidates }: { candidates: (Arrival & { routeCode: string })[] }) {
  const now = useNow();
  const resolved = candidates
    .map((arrival) => ({
      arrival,
      live: currentEstimate(arrival.state, arrival.etaAt, arrival.validUntil, now, arrival.reason),
    }))
    .find((item) => item.live.state !== "UNAVAILABLE");
  if (!resolved) return null;
  const { arrival, live } = resolved;
  return (
    <div className="spread" style={{ padding: "10px 12px", borderRadius: "var(--radius-control)", background: "var(--ground)" }}>
      <span className="row" style={{ gap: 8 }}>
        <RouteBadge code={arrival.routeCode} small />
        <span style={{ fontSize: 14 }}>Xe <span className="nowrap">{arrival.plate}</span></span>
      </span>
      {live.state === "ARRIVING" || live.minutes === null
        ? <span className="badge badge-best">Xe sắp đến</span>
        : <span className="minutes"><b style={{ fontSize: 18 }}>{live.minutes}</b><span>phút</span></span>}
    </div>
  );
}
