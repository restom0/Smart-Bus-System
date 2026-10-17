import { useMemo } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { Icon } from "../../components/Icon";
import { MapSplit } from "../../components/MapSplit";
import { TransitMap } from "../../components/TransitMap";
import { EmptyState, ErrorAlert, PositionSourceBadge, RouteBadge, Spinner } from "../../components/ui";
import { positionExpired, useNow } from "../../lib/live";
import { clock, hhmmToMinutes, minutesNowInVietnam } from "../../lib/format";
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

  if (route.isPending) return <Spinner />;
  if (route.error || !route.data) return <div style={{ padding: 24 }}><ErrorAlert error={route.error} /></div>;

  return (
    <MapSplit
      label="Thông tin tuyến"
      panel={
        <>
          <div className={styles.heading}>
            <Link to="/routes" className={styles.backButton} aria-label="Quay lại tìm tuyến"><Icon name="back" /></Link>
            <RouteBadge code={route.data.code} />
            <div className="stack" style={{ gap: 2 }}>
              <h1 style={{ fontSize: 20, lineHeight: "28px", fontWeight: 700 }}>{route.data.name}</h1>
              <span className={`${styles.small} mono`}>
                {route.data.operatingStart ?? "—"} – {route.data.operatingEnd ?? "—"}
                {route.data.headway ? ` · ${route.data.headway} phút/chuyến` : ""}
              </span>
            </div>
          </div>

          {directions.length === 0 ? (
            <EmptyState icon="route" title="Tuyến chưa có dữ liệu lộ trình" />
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
              {direction && (
                <span className={styles.small}>{direction.fromName} → {direction.toName}</span>
              )}

              <div className="stack" style={{ gap: 10 }}>
                <div className="spread">
                  <h2 className="section-title">Biểu đồ giờ</h2>
                  <span className="badge badge-muted">Lịch chạy</span>
                </div>
                {direction && direction.departures.length > 0 ? (
                  <div className={styles.times}>
                    {direction.departures.map((time) => (
                      <span key={time} className={`time-chip${time === nextDeparture ? " is-next" : ""}`}>{time}</span>
                    ))}
                  </div>
                ) : <span className={styles.small}>Chưa có biểu đồ giờ.</span>}
              </div>

              <div className="stack" style={{ gap: 10 }}>
                <h2 className="section-title">Xe đang chạy</h2>
                {/* BR-07: a failed request is reported, never shown as "no vehicles". */}
                <ErrorAlert error={vehicles.error} />
                {vehicles.data?.length ? vehicles.data.map((vehicle) => (
                  <Link key={vehicle.plate} to={`/vehicles/${encodeURIComponent(vehicle.plate)}`} className={styles.vehicle}>
                    <span className={styles.vehicleIcon}><Icon name="bus" /></span>
                    <span className={styles.grow}>
                      <span className="mono" style={{ fontWeight: 600 }}>{vehicle.plate}</span>
                      <span className={styles.small}>
                        {vehicle.stale || positionExpired(vehicle.validUntil, now) ? `Dữ liệu xe chưa cập nhật · ${clock(vehicle.observedAt)}`
                          : vehicle.nextStopName ? `Sắp tới ${vehicle.nextStopName}` : "Gần cuối tuyến"}
                      </span>
                      <PositionSourceBadge source={vehicle.source} />
                    </span>
                    <span style={{ color: "var(--primary)", fontWeight: 600, fontSize: 14 }}>Xem dự đoán</span>
                  </Link>
                )) : vehicles.error ? null : vehicles.isPending ? <Spinner label="Đang tải xe" />
                  : <span className={styles.small}>Hiện không có xe đang chạy ở chiều này.</span>}
              </div>

              <div className="stack" style={{ gap: 4 }}>
                <h2 className="section-title">Danh sách trạm</h2>
                <ol className={styles.list}>
                  {direction?.stops.map((stop) => (
                    <li key={stop.seq}>
                      <Link to={`/stations/${stop.stationId}`} className={styles.listLink}>
                        <span className={styles.stopNo}>{stop.seq}</span>
                        <span className={styles.grow} style={{ fontWeight: 500 }}>{stop.name}</span>
                      </Link>
                    </li>
                  ))}
                </ol>
              </div>
            </>
          )}
        </>
      }
      map={
        <TransitMap label={`Lộ trình tuyến ${route.data.code}`} path={path} routeStops={stops}
          vehicles={vehicles.data?.map((v) => ({ ...v, stale: v.stale || positionExpired(v.validUntil, now) }))}
          onSelectStation={(stationId) => navigate(`/stations/${stationId}`)}
          onSelectVehicle={(plate) => navigate(`/vehicles/${encodeURIComponent(plate)}`)} />
      }
    />
  );
}
