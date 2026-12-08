import { Link, useNavigate, useParams } from "react-router";

import { Icon } from "../../components/Icon";
import { MapSplit } from "../../components/MapSplit";
import { TransitMap } from "../../components/TransitMap";
import { Alert, ErrorAlert, Estimate, PositionSourceBadge, RouteBadge, SourceChip, Spinner } from "../../components/ui";
import { currentEstimate, useNow } from "../../lib/live";
import { clock, relativeAge } from "../../lib/format";
import { useStation, useStationArrivals, useStationMarkers } from "../../lib/queries";
import styles from "./public.module.css";

/** UC-02 / FR-05: routes through the station and, per route and direction, the 3 soonest vehicles. */
export function StationDetailPage() {
  const { stationId } = useParams();
  const id = Number(stationId);
  const navigate = useNavigate();
  const station = useStation(id);
  const arrivals = useStationArrivals(id);
  const markers = useStationMarkers();
  const now = useNow();

  if (station.isPending) return <Spinner />;
  if (station.error || !station.data) return <div style={{ padding: 24 }}><ErrorAlert error={station.error} /></div>;

  return (
    <MapSplit
      label="Thông tin trạm"
      panel={
        <>
          <div className={styles.heading}>
            <Link to="/stations" className={styles.backButton} aria-label="Quay lại tìm trạm"><Icon name="back" /></Link>
            <div className="stack" style={{ gap: 4 }}>
              <h1 style={{ fontSize: 20, lineHeight: "28px", fontWeight: 700 }}>{station.data.name}</h1>
              {station.data.address && <div className={styles.small}>{station.data.address}</div>}
              <div className="row" style={{ gap: 6, fontSize: 13, color: "var(--muted)" }}>
                <Icon name="clock" size={16} />Hiển thị lúc <span className="mono">{clock(new Date(now))}</span>
              </div>
            </div>
          </div>
          {arrivals.data && !arrivals.data.modelAvailable && (
            <Alert tone="warn" title="Dự đoán tạm thời không khả dụng">Danh sách tuyến và lịch chạy vẫn hiển thị.</Alert>
          )}
          <ErrorAlert error={arrivals.error} onRetry={() => void arrivals.refetch()} />
          {(arrivals.data?.groups ?? station.data.routes.map((route) => ({
            routeId: route.routeId, routeCode: route.code, routeName: route.name, direction: route.direction,
            directionLabel: route.directionLabel, headsign: route.headsign, nextScheduledDeparture: null,
            arrivals: [], emptyMessage: null,
          }))).map((group) => (
            <div key={`${group.routeId}-${group.direction}`} className={styles.group}>
              <Link to={`/routes/${group.routeId}?direction=${group.direction}`} className="row"
                style={{ color: "var(--ink)", textDecoration: "none" }}>
                <RouteBadge code={group.routeCode} small />
                <span style={{ fontWeight: 600, fontSize: 14 }}>{group.directionLabel} · hướng {group.headsign}</span>
              </Link>
              {group.arrivals.map((arrival) => {
                const estimate = currentEstimate(arrival.state, arrival.etaAt, arrival.validUntil, now, arrival.reason);
                const content = (
                  <>
                    <span className={styles.grow}>
                      <span className="mono" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>Xe {arrival.plate}</span>
                      <span className={styles.small}>
                        <span className={`live-dot${estimate.reason === "Dữ liệu xe chưa cập nhật" ? " is-stale" : ""}`}
                          style={{ marginRight: 6, verticalAlign: "middle" }} aria-hidden="true" />
                        Cập nhật {relativeAge(arrival.observedAt, now)} · {clock(arrival.observedAt)}
                      </span>
                      <PositionSourceBadge source={arrival.source} />
                    </span>
                    {estimate.state === "UNAVAILABLE" ? (
                      <span style={{ fontSize: 13, fontWeight: 600, color: "var(--warning)", textAlign: "right" }}>
                        {estimate.reason}
                      </span>
                    ) : (
                      <span className="stack" style={{ gap: 6, alignItems: "flex-end" }} aria-live="polite">
                        <Estimate {...estimate} plusMinusMinutes={arrival.plusMinusMinutes} compact />
                        <SourceChip kind="prediction" />
                      </span>
                    )}
                  </>
                );
                return estimate.state === "UNAVAILABLE" ? (
                  <div key={arrival.plate} className={styles.arrival}>{content}</div>
                ) : (
                  <Link key={arrival.plate} to={`/vehicles/${encodeURIComponent(arrival.plate)}`} className={styles.arrival}>
                    {content}
                  </Link>
                );
              })}
              {group.emptyMessage && <div className={styles.small}>{group.emptyMessage}</div>}
              {group.nextScheduledDeparture && (
                <div className="row" style={{ gap: 8, fontSize: 12 }}>
                  <SourceChip kind="schedule" />
                  Chuyến kế tiếp từ bến đầu <span className="mono" style={{ fontWeight: 600 }}>{group.nextScheduledDeparture}</span>
                </div>
              )}
            </div>
          ))}
        </>
      }
      map={
        <TransitMap
          label={`Vị trí trạm ${station.data.name}`}
          stations={markers.data}
          selectedStationId={id}
          initialCenter={[station.data.lat, station.data.lng]}
          onSelectStation={(stationIdSelected) => navigate(`/stations/${stationIdSelected}`)}
        />
      }
    />
  );
}
