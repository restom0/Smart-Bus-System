import { useMemo } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { Icon } from "../../components/Icon";
import { MapSplit } from "../../components/MapSplit";
import { TransitMap } from "../../components/TransitMap";
import { Alert, ErrorAlert, RouteBadge, SourceChip, Spinner, usePageTitle } from "../../components/ui";
import { ApiError } from "../../lib/api";
import { positionExpired, useNow } from "../../lib/live";
import { hhmmToMinutes, minutesNowInVietnam } from "../../lib/format";
import { decodePolyline } from "../../lib/polyline";
import { useRoute, useRouteVehicles } from "../../lib/queries";
import styles from "./public.module.css";

/** UC-01 / FR-04: two directions, timetable, ordered stops and running vehicles. */
export function RouteDetailPage() {
  const { routeId } = useParams();
  const id = Number(routeId);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const route = useRoute(id);
  usePageTitle(route.data ? `Tuyến ${route.data.code} — ${route.data.name}` : "Chi tiết tuyến");
  const now = useNow();
  const directions = route.data?.directions ?? [];
  const wanted = Number(params.get("direction") ?? directions[0]?.direction ?? 0);
  const direction = directions.find((d) => d.direction === wanted) ?? directions[0];
  const vehicles = useRouteVehicles(direction ? id : undefined, direction?.direction ?? 0);
  const path = useMemo(() => (direction?.path ? decodePolyline(direction.path) : []), [direction]);
  const stops = useMemo(
    () => direction?.stops.map((stop) => ({ id: stop.stationId, name: stop.name, lat: stop.lat, lng: stop.lng })) ?? [],
    [direction],
  );
  const nowMinutes = minutesNowInVietnam(new Date(now));
  const nextDeparture = direction?.departures.find((time) => hhmmToMinutes(time) >= nowMinutes);
  const staleKey = vehicles.data
    ? vehicles.data.map((v) => `${v.plate}:${v.stale || positionExpired(v.validUntil, now)}`).join(",")
    : "";
  const mapVehicles = useMemo(() => {
    if (!vehicles.data) return undefined;
    return vehicles.data.map((v) => ({
      plate: v.plate,
      lat: v.lat,
      lng: v.lng,
      stale: v.stale || positionExpired(v.validUntil, now),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vehicles.data, staleKey]);

  if (route.isPending) return <Spinner />;
  if (route.error instanceof ApiError && route.error.code === "ROUTE_INACTIVE") {
    return (
      <div style={{ padding: 24, maxWidth: 560, margin: "24px auto" }} className="stack">
        <Alert tone="warn" title="Tuyến ngừng sử dụng">
          {route.error.message}
        </Alert>
        <div className="row">
          <Link to="/routes" className="btn btn-primary">Tìm tuyến khác</Link>
          <Link to="/" className="btn btn-secondary">Về bản đồ</Link>
        </div>
      </div>
    );
  }
  if (route.error || !route.data) {
    return <div style={{ padding: 24 }}><ErrorAlert error={route.error} onRetry={() => void route.refetch()} /></div>;
  }

  return (
    <MapSplit
      label="Thông tin tuyến"
      panel={
        <>
          <div className={styles.heading} style={{ alignItems: "center" }}>
            <Link to="/routes" className={styles.backPlain} aria-label="Quay lại tìm tuyến"><Icon name="back" /></Link>
            <RouteBadge code={route.data.code} />
            <div className="stack" style={{ gap: 2, minWidth: 0 }}>
              <h1 style={{ fontSize: 18, lineHeight: "24px", fontWeight: 700 }}>{route.data.name}</h1>
              <span className={`${styles.small} mono`}>
                {route.data.operatingStart && route.data.operatingEnd
                  ? `${route.data.operatingStart} – ${route.data.operatingEnd}` : "Chưa có lịch chạy"}
              </span>
            </div>
          </div>

          {directions.length === 0 ? (
            <>
              <div className={styles.toggle} role="tablist" aria-label="Chiều">
                <button type="button" role="tab" aria-selected className={`${styles.toggleButton} ${styles.toggleActive}`} disabled>Lượt đi</button>
                <button type="button" role="tab" aria-selected={false} className={styles.toggleButton} disabled>Lượt về</button>
              </div>
              <section className={styles.panelCard}>
                <div className="spread">
                  <h2 className={styles.panelTitle}>Biểu đồ giờ</h2>
                  <SourceChip kind="schedule" />
                </div>
                <span className={styles.small}>Chưa có lịch chạy cho lượt này.</span>
              </section>
              <Alert tone="warn" title="Tuyến chưa có dữ liệu lộ trình">
                Tuyến {route.data.code} chưa có dữ liệu lộ trình nên chưa vẽ được bản đồ và danh sách trạm.
                {route.data.operatingStart ? "" : " Tuyến cũng chưa có lịch chạy nên chưa có biểu đồ giờ."}
              </Alert>
            </>
          ) : (
            <>
              <div className={styles.toggle} role="tablist" aria-label="Chiều">
                {directions.map((d) => (
                  <button key={d.direction} type="button" role="tab" aria-selected={d.direction === direction?.direction}
                    className={`${styles.toggleButton} ${d.direction === direction?.direction ? styles.toggleActive : ""}`}
                    onClick={() => setParams({ direction: String(d.direction) }, { replace: true })}>
                    {d.label}
                  </button>
                ))}
              </div>

              <section className={styles.panelCard}>
                <div className="spread">
                  <h2 className={styles.panelTitle}>Biểu đồ giờ</h2>
                  <SourceChip kind="schedule" />
                </div>
                {direction && direction.departures.length > 0 ? (
                  <div className={styles.times}>
                    {direction.departures.map((time) => (
                      <span key={time} className={`time-chip${time === nextDeparture ? " is-next" : ""}`}>{time}</span>
                    ))}
                  </div>
                ) : <span className={styles.small}>Chưa có biểu đồ giờ.</span>}
              </section>

              <section className={styles.panelCard}>
                <h2 className={styles.panelTitle}>Xe đang chạy</h2>
                {/* BR-07: a failed request is reported, never shown as "no vehicles". */}
                <ErrorAlert error={vehicles.error} onRetry={() => void vehicles.refetch()} />
                {vehicles.data?.length ? vehicles.data.map((vehicle) => {
                  const stale = vehicle.stale || positionExpired(vehicle.validUntil, now);
                  return (
                    <div key={vehicle.plate} className={styles.vehicle}>
                      <span className={styles.vehicleIcon}><Icon name="bus" size={16} /></span>
                      <span className={styles.grow}>
                        <span style={{ fontWeight: 700, fontSize: 14 }}>Xe <span className="nowrap">{vehicle.plate}</span></span>
                        <span className={styles.small}>
                          {stale ? "Dữ liệu xe chưa cập nhật"
                            : vehicle.nextStopName ? `Gần ${vehicle.nextStopName}` : "Gần cuối tuyến"}
                        </span>
                      </span>
                      <Link to={`/vehicles/${encodeURIComponent(vehicle.plate)}`} className={styles.vehicleLink}>
                        Xem giờ đến
                      </Link>
                    </div>
                  );
                }) : vehicles.error ? null : vehicles.isPending ? <Spinner label="Đang tải xe" />
                  : <span className={styles.small}>Hiện không có xe đang chạy ở chiều này.</span>}
              </section>

              <section className={styles.panelCard}>
                <h2 className={styles.panelTitle}>Danh sách trạm</h2>
                <ol className={styles.stopList}>
                  {direction?.stops.map((stop) => (
                    <li key={stop.seq}>
                      <Link to={`/stations/${stop.stationId}`} className={styles.stopLink}>
                        <span className={styles.stopNo}>{stop.seq}</span>
                        <span>{stop.name}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </section>
            </>
          )}
        </>
      }
      map={
        <TransitMap label={`Lộ trình tuyến ${route.data.code}`} path={path} routeStops={stops}
          vehicles={mapVehicles} legend={false} terminalLabels
          notice={directions.length === 0
            ? { title: "Tuyến chưa có dữ liệu lộ trình", body: `Tuyến ${route.data.code} · ${route.data.name}` } : undefined}
          overlay={direction && (
            <span className={styles.mapPill}>
              <RouteBadge code={route.data.code} small />
              <span>{direction.label} · {direction.fromName} → {direction.toName}</span>
            </span>
          )}
          onSelectStation={(stationId) => navigate(`/stations/${stationId}`)}
          onSelectVehicle={(plate) => navigate(`/vehicles/${encodeURIComponent(plate)}`)} />
      }
    />
  );
}
