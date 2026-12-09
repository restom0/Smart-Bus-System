import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { Icon } from "../../components/Icon";
import { Alert, ErrorAlert, Spinner, usePageTitle } from "../../components/ui";
import { useAdminRoute, useUpdateRouteSchedules } from "../../lib/adminQueries";
import type { AdminRouteDetail } from "../../lib/types";
import css from "../console.module.css";
import styles from "./RouteDirectionEditor.module.css";
import { DirectionPartDanger, partActive } from "./DirectionPartStatus";
import { DIRECTION_LABELS, RouteDirectionPicker, directionEndpoints } from "./RouteStopsEditorPage";

/** Pure helper so schedule generation can be unit-tested and used directly in the form (A4/A9). */
export function generateDepartureList(firstTime: string, lastTime: string, headwayMinutes: number): string[] {
  const parse = (value: string): number | null => {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
  };
  const start = parse(firstTime);
  const end = parse(lastTime);
  if (start === null || end === null || end < start || !Number.isFinite(headwayMinutes) || headwayMinutes < 1) {
    return [];
  }
  const out: string[] = [];
  for (let m = start; m <= end; m += Math.round(headwayMinutes)) {
    const hh = String(Math.floor(m / 60)).padStart(2, "0");
    const mm = String(m % 60).padStart(2, "0");
    out.push(`${hh}:${mm}`);
  }
  return out;
}

/** Figma "Thêm lịch chạy" (144-7982): route, direction and hours on the left; headway and departures on the right. */
export function RouteScheduleEditorPage() {
  const { routeId, direction } = useParams();
  const id = routeId ? Number(routeId) : 0;
  const dir = Number(direction) === 1 ? 1 : 0;
  const route = useAdminRoute(id || undefined);
  usePageTitle(route.data ? `Lịch chạy tuyến ${route.data.code} (${DIRECTION_LABELS[dir]})` : "Thêm lịch chạy");

  if (id && route.isPending) return <Spinner />;
  if (id && (route.error || !route.data)) return <ErrorAlert error={route.error} onRetry={() => void route.refetch()} />;

  const data = id ? route.data ?? null : null;
  return (
    <ScheduleEditorForm
      key={`${id}-${dir}`}
      route={data}
      direction={dir}
      initial={!data ? [] : dir === 0 ? data.outboundDepartures : data.inboundDepartures}
    />
  );
}

function medianGap(times: string[]): string {
  const minutes = times.map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)));
  const gaps = minutes.slice(1).map((m, i) => m - minutes[i]).sort((a, b) => a - b);
  return gaps.length ? String(gaps[Math.floor(gaps.length / 2)]) : "15";
}

function ScheduleEditorForm({ route, direction, initial }: {
  route: AdminRouteDetail | null;
  direction: number;
  initial: string[];
}) {
  const navigate = useNavigate();
  const save = useUpdateRouteSchedules(route?.id ?? 0, direction);
  const [firstTime, setFirstTime] = useState(initial[0] ?? route?.operatingStart ?? "05:00");
  const [lastTime, setLastTime] = useState(initial[initial.length - 1] ?? route?.operatingEnd ?? "20:00");
  const [headway, setHeadway] = useState(() => medianGap(initial));
  const [times, setTimes] = useState<string[]>(initial);
  const [newTime, setNewTime] = useState("");
  const [genError, setGenError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const back = "/admin/data?tab=schedules";

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const update = (next: string[]) => {
    setTimes(next);
    setDirty(true);
  };

  const handleGenerate = () => {
    const generated = generateDepartureList(firstTime, lastTime, Number(headway));
    if (generated.length === 0) {
      setGenError("Kiểm tra giờ chạy đầu, giờ chạy cuối (HH:mm) và giãn cách (từ 1 phút trở lên).");
      return;
    }
    setGenError(null);
    update(generated);
  };

  const addSingleTime = () => {
    const t = newTime.trim();
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(t)) return;
    update(Array.from(new Set([...times, t])).sort());
    setNewTime("");
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!route) return;
    save.mutate(times, {
      onSuccess: () => {
        setDirty(false);
        navigate(back, { state: { saved: `${route.code} · ${DIRECTION_LABELS[direction]}`, kind: "schedule" } });
      },
    });
  };

  const locked = !partActive(route, direction, "schedules");
  const title = locked ? "Xem lịch chạy" : initial.length ? "Sửa lịch chạy" : "Thêm lịch chạy";
  return (
    <form className="stack" onSubmit={submit}>
      <nav className={css.breadcrumb} aria-label="Đường dẫn">
        <Link to="/admin/data">Dữ liệu xe buýt</Link>
        <span>/</span>
        <Link to={back}>Lịch chạy</Link>
        <span>/</span>
        <span>{title}</span>
      </nav>
      <h1 className="page-title">{route && initial.length ? `${title} ${route.code} · ${DIRECTION_LABELS[direction]}` : title}</h1>

      <div className={css.columns}>
        <section className="card">
          <h2 className={css.cardTitle}>Thông tin lịch chạy</h2>
          <RouteDirectionPicker route={route} direction={direction} segment="schedules" describe={directionEndpoints} />
          <label className="field">
            Áp dụng
            <input className="input" readOnly value="Mọi ngày trong tuần, ngay khi lưu" />
          </label>
          <div className={styles.twoCols}>
            <label className="field">
              Giờ chạy đầu
              <input className="input mono" readOnly={locked} value={firstTime} onChange={(e) => setFirstTime(e.target.value)} placeholder="05:00" />
            </label>
            <label className="field">
              Giờ chạy cuối
              <input className="input mono" readOnly={locked} value={lastTime} onChange={(e) => setLastTime(e.target.value)} placeholder="20:00" />
            </label>
          </div>
        </section>

        <section className="card">
          <h2 className={css.cardTitle}>Giờ xuất bến</h2>
          <label className="field">
            Giãn cách (phút)
            <input className="input mono" inputMode="numeric" readOnly={locked} value={headway} onChange={(e) => setHeadway(e.target.value)} placeholder="15" />
          </label>
          <p className={styles.help}>
            Tạo chuyến từ giờ đầu, không vượt giờ cuối; tổng chuyến tự tính. Có thể sửa hoặc thêm giờ.
            Tạo lại sẽ thay danh sách đã chỉnh.
          </p>
          {genError && <Alert tone="bad" title={genError} />}
          <div>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!route || locked} onClick={handleGenerate}>
              Tạo danh sách giờ
            </button>
          </div>
          <ErrorAlert error={save.error} />
          {times.length > 0 && (
            <>
              <div className="spread">
                <strong>{times.length} chuyến</strong>
                {!locked && <button type="button" className="btn btn-ghost btn-sm" onClick={() => update([])}>Xóa tất cả</button>}
              </div>
              <div className={styles.times}>
                {times.map((t) => (
                  <span key={t} className="time-chip" style={{ gap: 6 }}>
                    {t}
                    {!locked && (
                      <button type="button" aria-label={`Xóa giờ ${t}`} onClick={() => update(times.filter((item) => item !== t))}
                        style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, display: "inline-flex" }}>
                        <Icon name="cross" size={12} />
                      </button>
                    )}
                  </span>
                ))}
              </div>
              {!locked && <div className="row" style={{ gap: 8, alignItems: "flex-end" }}>
                <label className="field" style={{ flex: 1 }}>
                  Thêm giờ (HH:mm)
                  <input className="input mono" value={newTime} onChange={(e) => setNewTime(e.target.value)} placeholder="06:05" />
                </label>
                <button type="button" className="btn btn-secondary" onClick={addSingleTime}>
                  <Icon name="plus" size={16} />Thêm
                </button>
              </div>}
            </>
          )}
        </section>
      </div>

      <div className={css.footerActions}>
        <Link to={back} className="btn btn-secondary" style={{ color: "var(--ink)" }}>Hủy</Link>
        <button type="submit" className="btn btn-primary" disabled={!route || locked || save.isPending}>
          {save.isPending ? "Đang lưu…" : "Lưu lịch chạy"}
        </button>
      </div>
      {route && initial.length > 0 && <DirectionPartDanger route={route} direction={direction} part="schedules" back={back} />}
    </form>
  );
}
