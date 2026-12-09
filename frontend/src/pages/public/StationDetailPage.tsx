import { Link, useNavigate, useParams } from "react-router";

import { Icon } from "../../components/Icon";
import { MapSplit } from "../../components/MapSplit";
import { TransitMap } from "../../components/TransitMap";
import { Alert, ErrorAlert, RouteBadge, Spinner } from "../../components/ui";
import { currentEstimate, useNow } from "../../lib/live";
import { clock, relativeAge } from "../../lib/format";
import { useRouteVehicles, useStation, useStationArrivals, useStationMarkers } from "../../lib/queries";
import styles from "./public.module.css";
import { useStationRouteLine } from "./stationRouteLine";
import { StopEta } from "./StopEta";

/** UC-02 / FR-05: routes through the station and, per route and direction, the 3 soonest vehicles. */
export function StationDetailPage() {
  const { stationId } = useParams();
  const id = Number(stationId);
  const navigate = useNavigate();
  const station = useStation(id);
  const arrivals = useStationArrivals(id);
  const markers = useStationMarkers();
  const now = useNow();
  // Figma 2-740: the map shows the route through the station and the buses heading to it.
  const line = useStationRouteLine(id);
  const routeVehicles = useRouteVehicles(line.routeId, line.direction ?? 0);

  if (station.isPending) return <Spinner />;
  if (station.error || !station.data) return <div style={{ padding: 24 }}><ErrorAlert error={station.error} /></div>;

  const groups = arrivals.data?.groups ?? station.data.routes.map((route) => ({
    routeId: route.routeId, routeCode: route.code, routeName: route.name, direction: route.direction,
    directionLabel: route.directionLabel, headsign: route.headsign, nextScheduledDeparture: null,
    arrivals: [], emptyMessage: null,
  }));
  const approaching = new Set(groups
    .filter((g) => g.routeId === line.routeId && g.direction === line.direction)
    .flatMap((g) => g.arrivals.map((a) => a.plate)));
  const mapVehicles = routeVehicles.data
    ?.filter((v) => approaching.has(v.plate))
    .map((v) => ({ plate: v.plate, lat: v.lat, lng: v.lng, stale: v.stale }));
  const hasSpread = groups.some((g) => g.arrivals.some((a) => a.plusMinusMinutes != null && a.plusMinusMinutes >= 1));

  return (
    <MapSplit
      label="Thông tin trạm"
      panel={
        <>
          <div className={styles.heading}>
            <Link to="/stations" className={styles.backPlain} aria-label="Quay lại tìm trạm"><Icon name="back" /></Link>
            <div className="stack" style={{ gap: 2, minWidth: 0 }}>
              <h1 className={styles.pageTitle}>{station.data.name}</h1>
              {station.data.address && <div className={styles.small}>{station.data.address}</div>}
              <div className="row" style={{ gap: 4, fontSize: 12, color: "var(--muted)" }}>
                <Icon name="clock" size={14} />Hiển thị lúc <span className="mono" style={{ fontWeight: 600, color: "var(--ink)" }}>{clock(new Date(now))}</span>
              </div>
            </div>
          </div>
          {hasSpread && <p className={styles.note}>± là sai số ước tính của mô hình cho từng dự đoán.</p>}
          {arrivals.data && !arrivals.data.modelAvailable && (
            <Alert tone="warn" title="Dự đoán tạm thời không khả dụng">Danh sách tuyến và lịch chạy vẫn hiển thị.</Alert>
          )}
          <ErrorAlert error={arrivals.error} onRetry={() => void arrivals.refetch()} />
          {groups.map((group) => (
            <section key={`${group.routeId}-${group.direction}`} className={styles.arrivalGroup}>
              <Link to={`/routes/${group.routeId}?direction=${group.direction}`} className={styles.arrivalHead}>
                <RouteBadge code={group.routeCode} small />
                <span>{group.directionLabel} · hướng {group.headsign}</span>
              </Link>
              {group.arrivals.map((arrival) => {
                const estimate = currentEstimate(arrival.state, arrival.etaAt, arrival.validUntil, now, arrival.reason);
                const stale = estimate.reason === "Dữ liệu xe chưa cập nhật";
                const content = (
                  <>
                    <span className={styles.grow}>
                      <span className={styles.arrivalPlate}>Xe <span className="nowrap">{arrival.plate}</span></span>
                      <span className={stale ? styles.arrivalAgeStale : styles.arrivalAge}>
                        Cập nhật {relativeAge(arrival.observedAt, now)}
                      </span>
                    </span>
                    <span aria-live="polite"><StopEta estimate={estimate} plusMinus={arrival.plusMinusMinutes} chip /></span>
                  </>
                );
                return estimate.state === "UNAVAILABLE" ? (
                  <div key={arrival.plate} className={styles.arrivalRow}>{content}</div>
                ) : (
                  <Link key={arrival.plate} to={`/vehicles/${encodeURIComponent(arrival.plate)}`} className={styles.arrivalRow}>
                    {content}
                  </Link>
                );
              })}
              {group.arrivals.length === 0 && (
                <div className={styles.arrivalEmpty}>{group.emptyMessage ?? "Hiện không có xe đang tới trạm"}</div>
              )}
              {group.nextScheduledDeparture && (
                <div className={styles.arrivalEmpty}>
                  Chuyến kế tiếp từ bến đầu <span className="mono" style={{ fontWeight: 600 }}>{group.nextScheduledDeparture}</span>
                </div>
              )}
            </section>
          ))}
        </>
      }
      map={
        <TransitMap
          label={`Vị trí trạm ${station.data.name}`}
          stations={markers.data}
          selectedStationId={id}
          path={line.path}
          routeStops={line.routeStops}
          vehicles={mapVehicles}
          initialCenter={[station.data.lat, station.data.lng]}
          legend={false}
          onSelectStation={(stationIdSelected) => navigate(`/stations/${stationIdSelected}`)}
        />
      }
    />
  );
}
