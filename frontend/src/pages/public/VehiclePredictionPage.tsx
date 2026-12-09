import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { Icon } from "../../components/Icon";
import { MapSplit } from "../../components/MapSplit";
import { TransitMap } from "../../components/TransitMap";
import { Alert, ErrorAlert, SourceChip, Spinner } from "../../components/ui";
import { currentEstimate, positionExpired, useNow } from "../../lib/live";
import { clock, formatMapEtaPill, relativeAge } from "../../lib/format";
import { decodePolyline } from "../../lib/polyline";
import { useRoute, useRouteVehicles, useVehiclePredictions } from "../../lib/queries";
import type { StopPrediction } from "../../lib/types";
import styles from "./public.module.css";
import { StopEta } from "./StopEta";

/** Straight-line distance in metres, enough to keep map labels apart. */
function metersBetween(a: readonly [number, number], b: readonly [number, number]): number {
  const toRad = Math.PI / 180;
  const x = (b[1] - a[1]) * toRad * Math.cos(((a[0] + b[0]) / 2) * toRad);
  const y = (b[0] - a[0]) * toRad;
  return Math.hypot(x, y) * 6_371_000;
}

const STATE_TEXT: Record<string, { tone: "warn" | "bad"; title: string; body?: string }> = {
  NO_POSITION: { tone: "warn", title: "Chưa lấy được vị trí xe", body: "Chưa nhận được vị trí của xe nên chưa dự đoán được giờ đến. Thông tin tuyến và trạm vẫn hiển thị bình thường." },
  STALE_POSITION: { tone: "warn", title: "Dữ liệu xe chưa cập nhật", body: "Không hiển thị số phút khi vị trí cũ hơn 120 giây." },
  MODEL_UNAVAILABLE: { tone: "warn", title: "Dự đoán tạm thời không khả dụng", body: "Hệ thống dự đoán đang tạm dừng nên chưa có giờ đến dự kiến. Bạn vẫn xem được lịch chạy và danh sách trạm của tuyến." },
  ROUTE_INACTIVE: { tone: "warn", title: "Tuyến đã ngừng sử dụng", body: "Không hiển thị dự đoán cho xe trên tuyến đã ngừng." },
};

/** UC-03 / FR-06: minutes and ETA at every stop still ahead of the vehicle (BR-01 to BR-07). */
export function VehiclePredictionPage() {
  const { plate = "" } = useParams();
  const navigate = useNavigate();
  const prediction = useVehiclePredictions(plate);
  const now = useNow();
  const route = useRoute(prediction.data?.routeId ?? undefined);
  // UC-03 2a (Figma 61-2215): a bus with no fix still has its registered route; its first direction is shown.
  const direction = route.data?.directions.find((d) => d.direction === prediction.data?.direction)
    ?? (prediction.data?.state === "NO_POSITION" && prediction.data.direction == null ? route.data?.directions[0] : undefined);
  const vehicles = useRouteVehicles(route.data?.id, direction?.direction ?? 0);
  const live = vehicles.data?.find((v) => v.plate === plate);
  const path = useMemo(() => (direction?.path ? decodePolyline(direction.path) : []), [direction]);
  const routeStops = useMemo(
    () => direction?.stops.map((stop) => ({ id: stop.stationId, name: stop.name, lat: stop.lat, lng: stop.lng })),
    [direction],
  );
  const liveStale = live ? (live.stale || positionExpired(live.validUntil, now)) : false;
  const firstStop = prediction.data?.state === "OK" && !liveStale ? prediction.data.stops[0] : undefined;
  const firstEstimate = firstStop
    ? currentEstimate(firstStop.state, firstStop.etaAt, prediction.data?.validUntil ?? null, now, firstStop.message)
    : null;
  const mapEtaLabel = firstEstimate ? formatMapEtaPill(firstEstimate.state, firstEstimate.minutes) : null;
  const mapVehicles = useMemo(
    () => (live ? [{ plate: live.plate, lat: live.lat, lng: live.lng, stale: liveStale, etaLabel: mapEtaLabel }] : []),
    [live, liveStale, mapEtaLabel],
  );
  const bySeq = new Map<number, StopPrediction>((prediction.data?.stops ?? []).map((stop) => [stop.seq, stop]));
  const firstAhead = prediction.data?.stops[0]?.seq ?? (live?.nextStopSeq ?? Number.MAX_SAFE_INTEGER);
  const [showPassed, setShowPassed] = useState(false);
  // Figma 2-449: the route behind the bus is grey, and the next stops after the first carry ETA pills on the map.
  const tracking = prediction.data?.state === "OK" && Boolean(live) && !liveStale;
  const passedStopIds = tracking ? direction?.stops.filter((stop) => stop.seq < firstAhead).map((stop) => stop.stationId) : undefined;
  // At most two pills, each at least ~700 m from the bus and from the previous pill, so they never overlap.
  const stopLabels: { id: number; label: string }[] = [];
  let lastPoint = live ? [live.lat, live.lng] as const : null;
  for (const stop of tracking ? (prediction.data?.stops ?? []).slice(1) : []) {
    if (stopLabels.length >= 2 || !lastPoint) break;
    const station = direction?.stops.find((s) => s.seq === stop.seq);
    if (!station || metersBetween(lastPoint, [station.lat, station.lng]) < 700) continue;
    const estimate = currentEstimate(stop.state, stop.etaAt, prediction.data?.validUntil ?? null, now, stop.message);
    const label = formatMapEtaPill(estimate.state, estimate.minutes);
    if (!label) continue;
    stopLabels.push({ id: station.stationId, label });
    lastPoint = [station.lat, station.lng];
  }

  if (prediction.isPending) return <Spinner />;
  if (!prediction.data) {
    return <div style={{ padding: 24 }}><ErrorAlert error={prediction.error} onRetry={() => void prediction.refetch()} /></div>;
  }
  const data = prediction.data;
  const expired = Boolean(data.observedAt) && positionExpired(data.validUntil, now);
  const problem = STATE_TEXT[expired ? "STALE_POSITION" : data.state];
  // Stops already passed are folded, keeping the last one for context (the list starts where the bus is).
  const passedCount = data.state === "OK" ? (direction?.stops.filter((stop) => stop.seq < firstAhead).length ?? 0) : 0;
  const hiddenPassed = showPassed ? 0 : Math.max(0, passedCount - 1);
  const hasSpread = (data.stops ?? []).some((s) => s.plusMinusMinutes != null && s.plusMinusMinutes >= 1);

  return (
    <MapSplit
      label="Dự đoán theo xe"
      tabletNarrow={data.state === "NO_POSITION"}
      panel={
        <>
          <div className={styles.heading}>
            <Link to={data.routeId ? `/routes/${data.routeId}?direction=${data.direction ?? 0}` : "/"}
              className={styles.backButton} aria-label="Quay lại tuyến"><Icon name="back" /></Link>
            <div className="stack" style={{ gap: 2 }}>
              <h1 style={{ fontSize: 20, lineHeight: "28px", fontWeight: 700 }}>
                Xe <span className="nowrap">{data.plate}</span>{(data.directionLabel ?? direction?.label) ? ` · ${data.directionLabel ?? direction?.label}` : ""}
              </h1>
              {route.data && direction && (
                <span className={styles.small}>Tuyến {route.data.code} · {direction.fromName} → {direction.toName}</span>
              )}
            </div>
          </div>
          <ErrorAlert error={prediction.error} onRetry={() => void prediction.refetch()} />
          {/* Figma 4-446 (mobile only): the next two stops sit above the sheet fold. */}
          {data.state === "OK" && (data.stops?.length ?? 0) > 0 && (
            <section className={styles.upcoming} aria-label="Sắp tới trên lộ trình của xe">
              <span className={styles.upcomingTitle}>Sắp tới trên lộ trình của xe</span>
              {data.stops!.slice(0, 2).map((stop) => (
                <div key={stop.seq} className={styles.upcomingRow}>
                  <span className={styles.upcomingName}>{stop.stationName}</span>
                  {stop.state === "ARRIVING" ? (
                    <span className="badge badge-best">Xe sắp đến</span>
                  ) : stop.minutes != null ? (
                    <span className={styles.upcomingEta}>
                      {stop.minutes}{stop.plusMinusMinutes ? ` ± ${stop.plusMinusMinutes}` : ""} phút{stop.eta ? ` · ${stop.eta}` : ""}
                    </span>
                  ) : <span className={styles.small}>{stop.message ?? "—"}</span>}
                </div>
              ))}
            </section>
          )}
          {/* Figma 61-2215: with no position yet the row stays and reads "Vị trí xe cập nhật —". */}
          <div className={`${styles.freshness}${expired ? ` ${styles.freshnessStale}` : ""}`}>
            <Icon name="clock" size={16} />
            {data.observedAt ? (
              <span>
                Vị trí xe cập nhật {relativeAge(data.observedAt, now)} ·{" "}
                <span className="mono" style={{ fontWeight: 600 }}>{clock(data.observedAt)}</span>
              </span>
            ) : <span>Vị trí xe cập nhật —</span>}
          </div>
          {hasSpread && (
            <p className={styles.small}>± là sai số ước tính của mô hình cho từng dự đoán.</p>
          )}
          {problem && (
            <Alert tone={problem.tone} title={problem.title}>
              {problem.body?.replace("vị trí của xe", `vị trí của Xe ${data.plate}`)}
            </Alert>
          )}

          {direction && (
            <ol className={styles.timeline} aria-label="Các trạm của chiều đang chạy" aria-live="polite">
              {hiddenPassed > 0 && (
                <li>
                  <button type="button" className={styles.passedToggle} onClick={() => setShowPassed(true)}>
                    <Icon name="history" size={16} />Xem {hiddenPassed} trạm xe đã qua
                  </button>
                </li>
              )}
              {direction.stops.map((stop, index) => {
                const passed = stop.seq < firstAhead && data.state === "OK";
                const original = bySeq.get(stop.seq);
                const estimate = original && currentEstimate(original.state, original.etaAt, data.validUntil, now, original.message);
                const isLast = index === direction.stops.length - 1;
                const showBus = data.state === "OK" && stop.seq === firstAhead;
                if (passed && index < hiddenPassed) return null;
                const isFirstShown = index === hiddenPassed;
                const topPassed = index > 0 && direction.stops[index - 1].seq < firstAhead && data.state === "OK";
                const refParts = [
                  original?.scheduledEta ? `Lịch chạy ${original.scheduledEta}` : null,
                  original?.externalEta ? `ETA nguồn ngoài ${original.externalEta}` : null,
                ].filter(Boolean);
                return (
                  <li key={stop.seq}>
                    {showBus && (
                      <div className={styles.timelineItem} style={{ minHeight: 32 }}>
                        <div className={styles.rail}>
                          {!isFirstShown && <span className={`${styles.railTop} ${styles.railPassed}`} />}
                          <span className={styles.railBottom} />
                          <span className={`${styles.railDot} ${styles.railDotBus}`} />
                        </div>
                        <div className={styles.busHere}>Vị trí hiện tại của xe</div>
                      </div>
                    )}
                    <div className={styles.timelineItem}>
                      <div className={`${styles.rail}${passed ? "" : ` ${styles.railCard}`}`}>
                        {(showBus || !isFirstShown) && (
                          <span className={`${styles.railTop} ${passed || (topPassed && !showBus) ? styles.railPassed : ""}`} />
                        )}
                        {!isLast && <span className={`${styles.railBottom} ${passed ? styles.railPassed : ""}`} />}
                        <span className={`${styles.railDot} ${passed ? styles.railDotPassed : ""}`} />
                      </div>
                      {passed ? (
                        <div className={styles.passedStop}>
                          <span>{stop.name}</span>
                          <span className={styles.small}>Đã qua</span>
                        </div>
                      ) : (
                        <div className={styles.stopCard}>
                          <div className={styles.stopInfo}>
                            <span className={styles.stopName}>{stop.name}</span>
                            {estimate && estimate.state !== "UNAVAILABLE" && (
                              <SourceChip kind="prediction" label={data.sourceLabel} />
                            )}
                            {refParts.length > 0 && <span className={styles.stopRef}>{refParts.join(" · ")}</span>}
                          </div>
                          {estimate && <StopEta estimate={estimate} plusMinus={original?.plusMinusMinutes} />}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </>
      }
      map={
        <TransitMap label={`Vị trí xe ${data.plate}`} path={path}
          routeStops={routeStops}
          passedPoint={tracking && live ? [live.lat, live.lng] : undefined}
          passedStopIds={passedStopIds} stopLabels={stopLabels.length ? stopLabels : undefined}
          vehicles={mapVehicles} legend={false}
          onSelectStation={(stationId) => navigate(`/stations/${stationId}`)} />
      }
    />
  );
}
