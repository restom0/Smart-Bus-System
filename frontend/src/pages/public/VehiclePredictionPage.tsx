import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { Icon } from "../../components/Icon";
import { MapSplit } from "../../components/MapSplit";
import { TransitMap } from "../../components/TransitMap";
import { Alert, ErrorAlert, Estimate, PositionSourceBadge, SourceChip, Spinner } from "../../components/ui";
import { currentEstimate, positionExpired, useNow } from "../../lib/live";
import { clock, formatMapEtaPill, hhmmToMinutes, minutesNowInVietnam, relativeAge } from "../../lib/format";
import { decodePolyline } from "../../lib/polyline";
import { useRoute, useRouteVehicles, useVehiclePredictions } from "../../lib/queries";
import type { StopPrediction } from "../../lib/types";
import styles from "./public.module.css";

const STATE_TEXT: Record<string, { tone: "warn" | "bad"; title: string; body?: string }> = {
  NO_POSITION: { tone: "warn", title: "Chưa lấy được vị trí xe", body: "Thông tin tuyến và trạm vẫn hiển thị." },
  STALE_POSITION: { tone: "warn", title: "Dữ liệu xe chưa cập nhật", body: "Không hiển thị số phút khi vị trí cũ hơn 120 giây." },
  MODEL_UNAVAILABLE: { tone: "warn", title: "Dự đoán tạm thời không khả dụng", body: "Biểu đồ giờ và danh sách trạm vẫn hiển thị." },
  ROUTE_INACTIVE: { tone: "warn", title: "Tuyến đã ngừng sử dụng", body: "Không hiển thị dự đoán cho xe trên tuyến đã ngừng." },
};

/** UC-03 / FR-06: minutes and ETA at every stop still ahead of the vehicle (BR-01 to BR-07). */
export function VehiclePredictionPage() {
  const { plate = "" } = useParams();
  const navigate = useNavigate();
  const prediction = useVehiclePredictions(plate);
  const now = useNow();
  const route = useRoute(prediction.data?.routeId ?? undefined);
  const direction = route.data?.directions.find((d) => d.direction === prediction.data?.direction);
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
  const nowMinutes = minutesNowInVietnam(new Date(now));
  const nextScheduled = direction?.departures.find((time) => hhmmToMinutes(time) >= nowMinutes) ?? null;
  const upcomingSummary = data.state === "OK" && !expired
    ? (data.stops ?? []).slice(0, 2).map((stop) => ({
      stop,
      estimate: currentEstimate(stop.state, stop.etaAt, data.validUntil, now, stop.message),
    }))
    : [];
  const hasSpread = (data.stops ?? []).some((s) => s.plusMinusMinutes != null && s.plusMinusMinutes >= 1);

  return (
    <MapSplit
      label="Dự đoán theo xe"
      panel={
        <>
          <div className={styles.heading}>
            <Link to={data.routeId ? `/routes/${data.routeId}?direction=${data.direction ?? 0}` : "/"}
              className={styles.backButton} aria-label="Quay lại tuyến"><Icon name="back" /></Link>
            <div className="stack" style={{ gap: 2 }}>
              <h1 style={{ fontSize: 20, lineHeight: "28px", fontWeight: 700 }}>
                Xe {data.plate}{data.directionLabel ? ` · ${data.directionLabel}` : ""}
              </h1>
              {route.data && direction && (
                <span className={styles.small}>Tuyến {route.data.code} · {direction.fromName} → {direction.toName}</span>
              )}
            </div>
          </div>
          <PositionSourceBadge source={data.source} />
          <ErrorAlert error={prediction.error} onRetry={() => void prediction.refetch()} />
          {data.observedAt && (
            <div className="row" style={{ gap: 8, fontSize: 14, color: expired ? "var(--warning)" : "var(--ink)" }}>
              <span className={`live-dot${expired ? " is-stale" : ""}`} aria-hidden="true" />
              <span>
                Vị trí xe cập nhật <strong>{relativeAge(data.observedAt, now)}</strong> ·{" "}
                <span className="mono">{clock(data.observedAt)}</span>
              </span>
            </div>
          )}
          {problem && <Alert tone={problem.tone} title={problem.title}>{problem.body}</Alert>}

          {upcomingSummary.length > 0 && (
            <div className="card card-tight" role="status" aria-live="polite" style={{ background: "var(--surface-alt)" }}>
              <span className="eyebrow">Sắp tới trên lộ trình của xe</span>
              {upcomingSummary.map(({ stop, estimate }) => (
                <div key={stop.seq} className="spread">
                  <span style={{ fontWeight: 600, fontSize: 14 }}>{stop.stationName}</span>
                  {estimate.reason ? <span className={styles.small}>{estimate.reason}</span>
                    : <Estimate {...estimate} plusMinusMinutes={stop.plusMinusMinutes} compact />}
                </div>
              ))}
            </div>
          )}

          {nextScheduled && (
            <div className="row" style={{ gap: 8, fontSize: 12, color: "var(--muted)" }}>
              <span>Tham khảo từ nhà xe:</span>
              <SourceChip kind="schedule" label={`Lịch chạy ${nextScheduled}`} />
            </div>
          )}

          {direction && (
            <ol className={styles.timeline} aria-label="Các trạm của chiều đang chạy">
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
                const refParts = [
                  original?.scheduledEta ? `Lịch chạy ${original.scheduledEta}` : null,
                  original?.externalEta ? `ETA nguồn ngoài ${original.externalEta}` : null,
                ].filter(Boolean);
                return (
                  <li key={stop.seq}>
                    {showBus && (
                      <div className={styles.timelineItem} style={{ minHeight: 44 }}>
                        <div className={styles.rail}>
                          <span className={`${styles.railDot} ${styles.railDotBus}`} />
                          <span className={styles.railLine} />
                        </div>
                        <div className={styles.timelineBody} style={{ fontWeight: 600, color: "var(--warning)" }}>
                          Vị trí hiện tại của xe
                        </div>
                      </div>
                    )}
                    <div className={styles.timelineItem}>
                      <div className={styles.rail}>
                        <span className={`${styles.railDot} ${passed ? styles.railDotPassed : ""}`} />
                        {!isLast && <span className={`${styles.railLine} ${passed ? styles.railLinePassed : ""}`} />}
                      </div>
                      <div className={styles.timelineBody}>
                        <div className="spread">
                          <span style={{ fontWeight: passed ? 400 : 600, color: passed ? "var(--subtle)" : "var(--ink)" }}>
                            {stop.name}
                          </span>
                          {passed ? <span className={styles.small}>Đã qua</span>
                            : estimate && estimate.state !== "UNAVAILABLE" && <SourceChip kind="prediction" label={data.sourceLabel} />}
                        </div>
                        {!passed && estimate && (
                          <div style={{ alignSelf: "flex-start" }}>
                            {estimate.reason ? <span className={styles.small}>{estimate.reason}</span>
                              : <Estimate {...estimate} plusMinusMinutes={original?.plusMinusMinutes} />}
                          </div>
                        )}
                        {!passed && refParts.length > 0 && (
                          <span className={styles.small}>Tham khảo từ nhà xe: {refParts.join(" · ")}</span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {hasSpread && (
            <p className={styles.small}>± là sai số ước tính của mô hình cho từng dự đoán.</p>
          )}
        </>
      }
      map={
        <TransitMap label={`Vị trí xe ${data.plate}`} path={path}
          routeStops={routeStops}
          vehicles={mapVehicles}
          onSelectStation={(stationId) => navigate(`/stations/${stationId}`)} />
      }
    />
  );
}
