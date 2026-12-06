import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { Icon } from "../../components/Icon";
import { MapSplit } from "../../components/MapSplit";
import { TransitMap } from "../../components/TransitMap";
import { Alert, EmptyState, ErrorAlert, PositionSourceBadge, RouteBadge, SourceChip, Spinner, usePageTitle } from "../../components/ui";
import { ApiError } from "../../lib/api";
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
  const [selectedPlate, setSelectedPlate] = useState<string | null>(null);
  const route = useRoute(id);
  usePageTitle(route.data ? `Tuyến ${route.data.code} — ${route.data.name}` : "Chi tiết tuyến");
  const now = useNow();
  const directions = route.data?.directions ?? [];
  const wanted = Number(params.get("direction") ?? directions[0]?.direction ?? 0);
  const direction = directions.find((d) => d.direction === wanted) ?? directions[0];
  const vehicles = useRouteVehicles(direction ? id : undefined, direction?.direction ?? 0);
  const selectedVehicle = vehicles.data?.find((v) => v.plate === selectedPlate) ?? null;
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
                  <SourceChip kind="schedule" />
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
                <ErrorAlert error={vehicles.error} onRetry={() => void vehicles.refetch()} />
                {vehicles.data?.length ? vehicles.data.map((vehicle) => {
                  const isPicked = selectedPlate === vehicle.plate;
                  return (
                    <div key={vehicle.plate} className={styles.vehicle} style={isPicked ? { borderColor: "var(--primary)", background: "var(--primary-soft)" } : undefined}>
                      <span className={styles.vehicleIcon}><Icon name="bus" /></span>
                      <span className={styles.grow}>
                        <span className="row" style={{ gap: 6 }}>
                          <span className="mono" style={{ fontWeight: 600 }}>{vehicle.plate}</span>
                          {direction && <span className="badge badge-muted">{direction.label}</span>}
                        </span>
                        <span className={styles.small}>
                          {vehicle.stale || positionExpired(vehicle.validUntil, now) ? `Dữ liệu xe chưa cập nhật · ${clock(vehicle.observedAt)}`
                            : vehicle.nextStopName ? `Sắp tới ${vehicle.nextStopName} · ${clock(vehicle.observedAt)}` : `Gần cuối tuyến · ${clock(vehicle.observedAt)}`}
                        </span>
                        <span className="row" style={{ gap: 6, marginTop: 2 }}>
                          <PositionSourceBadge source={vehicle.source} />
                          <button type="button" className="btn btn-ghost btn-sm" style={{ padding: "0 8px", fontSize: 12 }}
                            onClick={() => setSelectedPlate(isPicked ? null : vehicle.plate)}>
                            {isPicked ? "Bỏ đánh dấu trạm" : "Đánh dấu trạm đã qua"}
                          </button>
                        </span>
                      </span>
                      <Link to={`/vehicles/${encodeURIComponent(vehicle.plate)}`}
                        style={{ color: "var(--primary)", fontWeight: 600, fontSize: 14, textDecoration: "none", whiteSpace: "nowrap" }}>
                        Xem giờ đến
                      </Link>
                    </div>
                  );
                }) : vehicles.error ? null : vehicles.isPending ? <Spinner label="Đang tải xe" />
                  : <span className={styles.small}>Hiện không có xe đang chạy ở chiều này.</span>}
              </div>

              <div className="stack" style={{ gap: 4 }}>
                <div className="spread">
                  <h2 className="section-title">Danh sách trạm</h2>
                  {selectedVehicle && (
                    <span className={styles.small}>Xe {selectedVehicle.plate}</span>
                  )}
                </div>
                <ol className={styles.list}>
                  {direction?.stops.map((stop) => {
                    const passed = selectedVehicle?.nextStopSeq != null && stop.seq < selectedVehicle.nextStopSeq;
                    return (
                      <li key={stop.seq} style={passed ? { opacity: 0.55 } : undefined}>
                        <Link to={`/stations/${stop.stationId}`} className={styles.listLink}>
                          <span className={styles.stopNo} style={passed ? { background: "var(--surface-alt)", color: "var(--subtle)" } : undefined}>{stop.seq}</span>
                          <span className={styles.grow}>
                            <span style={{ fontWeight: 500, display: "block" }}>{stop.name}</span>
                            <span className={styles.small}>
                              {(stop.distanceM / 1000).toFixed(1)} km từ đầu tuyến{passed ? " · đã qua" : ""}
                            </span>
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              </div>
            </>
          )}
        </>
      }
      map={
        <TransitMap label={`Lộ trình tuyến ${route.data.code}`} path={path} routeStops={stops}
          vehicles={mapVehicles}
          onSelectStation={(stationId) => navigate(`/stations/${stationId}`)}
          onSelectVehicle={(plate) => navigate(`/vehicles/${encodeURIComponent(plate)}`)} />
      }
    />
  );
}
