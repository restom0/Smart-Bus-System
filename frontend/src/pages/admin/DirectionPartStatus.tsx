import { useState } from "react";
import { useNavigate } from "react-router";

import { Dialog, ErrorAlert, RouteBadge } from "../../components/ui";
import { useSetDirectionPartStatus } from "../../lib/adminQueries";
import type { AdminRouteDetail } from "../../lib/types";
import css from "../console.module.css";
import styles from "./RouteEditorPage.module.css";

const DIRECTION_LABELS = ["Lượt đi", "Lượt về"];

/** Whether a direction's stop list ("stops") or timetable ("schedules") is still in use. */
export function partActive(route: AdminRouteDetail | null, direction: number, part: "stops" | "schedules") {
  const state = route?.directionStates?.find((item) => item.direction === direction);
  if (!state) return true;
  return part === "stops" ? state.stopsActive : state.scheduleActive;
}

/**
 * Figma "Ngừng sử dụng lộ trình" (64-7336, 144-7230) and "Ngừng sử dụng lịch chạy" (64-7486, 144-7718): the danger
 * section at the foot of the editor and its confirmation. The records stay; passengers no longer see them.
 */
export function DirectionPartDanger({ route, direction, part, back }: {
  route: AdminRouteDetail;
  direction: number;
  part: "stops" | "schedules";
  back: string;
}) {
  const navigate = useNavigate();
  const setStatus = useSetDirectionPartStatus(route.id, direction, part);
  const [confirm, setConfirm] = useState(false);
  const active = partActive(route, direction, part);
  const stops = part === "stops";
  const noun = stops ? "lộ trình" : "lịch chạy";
  const Noun = stops ? "Lộ trình" : "Lịch chạy";
  const name = `${route.code} · ${DIRECTION_LABELS[direction]}`;
  const departures = (direction === 0 ? route.outboundDepartures : route.inboundDepartures).length;
  const references = stops
    ? [`Tuyến · ${route.name}`, ...(departures > 0 ? ["Lịch chạy · Thứ 2 – Chủ nhật"] : [])]
    : [`Tuyến · ${route.name}`, `Lộ trình · ${DIRECTION_LABELS[direction]}`];
  const kind = stops ? "stops" : "schedule";

  return (
    <>
      <section className={`card ${styles.danger}`}>
        <div className={styles.dangerText}>
          <h2 className={css.cardTitle} style={{ color: "var(--danger)" }}>
            {active ? `Ngừng sử dụng ${noun}` : `${Noun} đang ngừng sử dụng`}
          </h2>
          <p className={css.small}>
            {!active ? `${Noun} ${name} đang ẩn khỏi ứng dụng hành khách và chỉ xem được.`
              : stops
                ? `Lộ trình sẽ ẩn khỏi ứng dụng hành khách và không nhận dữ liệu mới. Dữ liệu cũ vẫn được lưu${departures > 0 ? "; 1 lịch chạy đang dùng lộ trình này cần cập nhật sau đó" : ""}.`
                : "Lịch chạy sẽ ẩn khỏi ứng dụng hành khách và không nhận dữ liệu mới. Dữ liệu cũ vẫn được lưu; tuyến và lộ trình không đổi."}
          </p>
          <ErrorAlert error={setStatus.error} />
        </div>
        {active ? (
          <button type="button" className={`btn ${styles.dangerButton}`} onClick={() => setConfirm(true)}>
            Ngừng sử dụng {noun}…
          </button>
        ) : (
          <button type="button" className="btn btn-secondary" disabled={setStatus.isPending}
            onClick={() => setStatus.mutate(true, { onSuccess: () => navigate(back, { state: { saved: name, kind, resumed: true } }) })}>
            Dùng lại {noun}
          </button>
        )}
      </section>

      {confirm && (
        <Dialog danger title={`Ngừng sử dụng ${noun} ${name}?`} onClose={() => setConfirm(false)}
          subtitle={stops
            ? `Lộ trình thuộc 1 tuyến${departures > 0 ? " và đang được 1 lịch chạy tham chiếu" : ""}.`
            : "Lịch chạy thuộc 1 tuyến và 1 lộ trình."}>
          <ul className={`${css.issues} ${css.refs}`}>
            {references.map((label) => (
              <li key={label}>
                <RouteBadge code={route.code} small />
                <span>{label}</span>
              </li>
            ))}
          </ul>
          <p style={{ fontSize: 14 }}>
            {Noun} sẽ không còn hiển thị với Bus user. Bản ghi {noun} vẫn được giữ trong cơ sở dữ liệu.
          </p>
          <div className={css.footerActions}>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirm(false)}>Hủy</button>
            <button type="button" className="btn btn-danger" disabled={setStatus.isPending}
              onClick={() => setStatus.mutate(false, {
                onSuccess: () => { setConfirm(false); navigate(back, { state: { saved: name, kind, stopped: true } }); },
              })}>
              Xác nhận ngừng sử dụng
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
