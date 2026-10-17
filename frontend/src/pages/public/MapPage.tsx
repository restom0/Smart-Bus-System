import { useCallback, useState } from "react";
import { Link } from "react-router";

import { Icon } from "../../components/Icon";
import { MapSplit } from "../../components/MapSplit";
import { TransitMap } from "../../components/TransitMap";
import { ErrorAlert, Estimate, RouteBadge, Spinner } from "../../components/ui";
import { useStation, useStationArrivals, useStationMarkers } from "../../lib/queries";
import styles from "./public.module.css";

/** FR-01: every active station on the map; picking one previews it. */
export function MapPage() {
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
          <ErrorAlert error={markers.error} />
          {selected !== null ? (
            <SelectedStation stationId={selected} />
          ) : (
            <p className={styles.small}>Chọn một trạm trên bản đồ để xem tuyến đi qua và xe sắp đến.</p>
          )}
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
  const next = arrivals.data?.groups
    .flatMap((group) => group.arrivals.map((arrival) => ({ ...arrival, routeCode: group.routeCode })))
    .find((arrival) => arrival.state !== "UNAVAILABLE");
  // BR-07: loading and failures of the selected station are shown instead of an empty panel.
  if (station.isPending) return <Spinner label="Đang tải thông tin trạm" />;
  if (!station.data) return <ErrorAlert error={station.error ?? new Error("Không tải được thông tin trạm")} />;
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
      <ErrorAlert error={arrivals.error} />
      {next && (
        <div className="spread" style={{ padding: "12px 14px", borderRadius: 12, background: "var(--ground)" }}>
          <span className="row">
            <RouteBadge code={next.routeCode} small />
            <span style={{ fontWeight: 500, fontSize: 14 }}>Xe {next.plate}</span>
          </span>
          <Estimate state={next.state} minutes={next.minutes} eta={next.eta} compact />
        </div>
      )}
      <Link to={`/stations/${stationId}`} className="btn btn-primary btn-block" style={{ minHeight: 48, fontSize: 16 }}>
        Xem thông tin trạm
      </Link>
    </div>
  );
}
