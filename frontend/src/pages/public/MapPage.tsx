import { useCallback, useState } from "react";
import { Link } from "react-router";

import { Icon } from "../../components/Icon";
import { MapSplit } from "../../components/MapSplit";
import { TransitMap } from "../../components/TransitMap";
import { ErrorAlert, Estimate, PositionSourceBadge, RouteBadge, SourceChip, Spinner } from "../../components/ui";
import { homeFor, useAuth } from "../../lib/auth";
import { currentEstimate, useNow } from "../../lib/live";
import { useStation, useStationArrivals, useStationMarkers } from "../../lib/queries";
import type { Arrival } from "../../lib/types";
import styles from "./public.module.css";

/** FR-01: every active station on the map; picking one previews it. */
export function MapPage() {
  const { user } = useAuth();
  const markers = useStationMarkers();
  const [selected, setSelected] = useState<number | null>(null);
  const select = useCallback((id: number) => setSelected(id), []);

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
          onSelectStation={select} />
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
      <div className="spread" style={{ alignItems: "flex-start" }}>
        <div className="stack" style={{ gap: 4 }}>
          <span className="eyebrow">Trạm đã chọn trên bản đồ</span>
          <h2 style={{ fontSize: 20, lineHeight: "28px", fontWeight: 600 }}>{station.data.name}</h2>
          {station.data.address && <span className={styles.small}>{station.data.address}</span>}
        </div>
        <div className="row" style={{ gap: 6 }}>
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
    <div className="spread" style={{ padding: "12px 14px", borderRadius: 12, background: "var(--ground)" }}>
      <span className="row" style={{ gap: 6 }}>
        <RouteBadge code={arrival.routeCode} small />
        <span style={{ fontWeight: 500, fontSize: 14 }}>Xe {arrival.plate}</span>
        <PositionSourceBadge source={arrival.source} />
      </span>
      <span className="row" style={{ gap: 6 }}>
        <SourceChip kind="prediction" />
        <Estimate state={live.state} minutes={live.minutes} plusMinusMinutes={arrival.plusMinusMinutes} eta={live.eta} compact />
      </span>
    </div>
  );
}
