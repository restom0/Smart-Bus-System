import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { Icon } from "../../components/Icon";
import { Alert, ErrorAlert, Spinner, usePageTitle } from "../../components/ui";
import { useAdminRoute, useUpdateRouteSchedules } from "../../lib/adminQueries";
import css from "../console.module.css";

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

/** UC-04: Dedicated per-direction schedule form with generator (first/last/headway) and editable list (A4). */
export function RouteScheduleEditorPage() {
  const { routeId, direction } = useParams();
  const id = Number(routeId);
  const dir = Number(direction) === 1 ? 1 : 0;
  const route = useAdminRoute(id);
  const dirLabel = dir === 0 ? "Lượt đi" : "Lượt về";
  usePageTitle(route.data ? `Lịch chạy tuyến ${route.data.code} (${dirLabel})` : "Sửa lịch chạy");

  if (route.isPending) return <Spinner />;
  if (route.error || !route.data) return <ErrorAlert error={route.error} onRetry={() => void route.refetch()} />;

  const initial = dir === 0 ? route.data.outboundDepartures : route.data.inboundDepartures;
  return (
    <ScheduleEditorForm
      key={`${id}-${dir}`}
      routeId={id}
      routeCode={route.data.code}
      routeName={route.data.name}
      direction={dir}
      dirLabel={dirLabel}
      initial={initial}
      defaultFirst={route.data.operatingStart ?? "05:00"}
      defaultLast={route.data.operatingEnd ?? "20:00"}
    />
  );
}

function ScheduleEditorForm({ routeId, routeCode, routeName, direction, dirLabel, initial, defaultFirst, defaultLast }: {
  routeId: number;
  routeCode: string;
  routeName: string;
  direction: number;
  dirLabel: string;
  initial: string[];
  defaultFirst: string;
  defaultLast: string;
}) {
  const navigate = useNavigate();
  const save = useUpdateRouteSchedules(routeId, direction);
  const [firstTime, setFirstTime] = useState(initial[0] ?? defaultFirst);
  const [lastTime, setLastTime] = useState(initial[initial.length - 1] ?? defaultLast);
  const [headway, setHeadway] = useState("15");
  const [times, setTimes] = useState<string[]>(initial);
  const [newTime, setNewTime] = useState("");
  const [genError, setGenError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const handleGenerate = () => {
    const minutes = Number(headway);
    const generated = generateDepartureList(firstTime, lastTime, minutes);
    if (generated.length === 0) {
      setGenError("Kiểm tra giờ đầu, giờ cuối (HH:mm) và giãn cách (từ 1 phút trở lên).");
      return;
    }
    setGenError(null);
    setTimes(generated);
    setDirty(true);
  };

  const addSingleTime = () => {
    const t = newTime.trim();
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(t)) return;
    const next = Array.from(new Set([...times, t])).sort();
    setTimes(next);
    setNewTime("");
    setDirty(true);
  };

  const removeTime = (t: string) => {
    setTimes(times.filter((item) => item !== t));
    setDirty(true);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(times, {
      onSuccess: () => {
        setDirty(false);
        navigate(`/admin/data?tab=schedules&route=${routeId}`);
      },
    });
  };

  return (
    <>
      <nav className={css.breadcrumb} aria-label="Đường dẫn">
        <Link to="/admin/data?tab=schedules">Dữ liệu xe buýt</Link>
        <span>/</span>
        <span>Lịch chạy tuyến {routeCode} · {dirLabel}</span>
      </nav>
      <div>
        <h1 className="page-title">Lịch chạy tuyến {routeCode} · {dirLabel}</h1>
        <p className={css.subtitle}>{routeName}</p>
      </div>

      <form className={css.columns} onSubmit={submit}>
        <section className="card">
          <h2 className={css.cardTitle}>Tạo nhanh biểu đồ giờ</h2>
          <div className="grid-auto" style={{ gap: 12 }}>
            <label className="field">
              Giờ xuất bến đầu
              <input className="input mono" value={firstTime} onChange={(e) => setFirstTime(e.target.value)} placeholder="05:00" />
            </label>
            <label className="field">
              Giờ xuất bến cuối
              <input className="input mono" value={lastTime} onChange={(e) => setLastTime(e.target.value)} placeholder="20:00" />
            </label>
            <label className="field">
              Giãn cách (phút)
              <input className="input mono" inputMode="numeric" value={headway} onChange={(e) => setHeadway(e.target.value)} placeholder="15" />
            </label>
          </div>
          {genError && <Alert tone="bad" title={genError} />}
          <div>
            <button type="button" className="btn btn-secondary" onClick={handleGenerate}>
              Tạo danh sách giờ
            </button>
          </div>

          <div className="row" style={{ gap: 8, paddingTop: 8, borderTop: "1px solid var(--row-line)" }}>
            <label className="field" style={{ flex: 1 }}>
              Thêm giờ lẻ (HH:mm)
              <input className="input mono" value={newTime} onChange={(e) => setNewTime(e.target.value)} placeholder="06:05" />
            </label>
            <button type="button" className="btn btn-secondary" style={{ alignSelf: "flex-end" }} onClick={addSingleTime}>
              <Icon name="plus" size={16} />Thêm
            </button>
          </div>
        </section>

        <section className="card">
          <div className="spread">
            <h2 className={css.cardTitle}>Danh sách giờ xuất bến ({times.length} lượt)</h2>
            {times.length > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setTimes([]); setDirty(true); }}>
                Xóa tất cả
              </button>
            )}
          </div>
          <ErrorAlert error={save.error} />
          {times.length > 0 ? (
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              {times.map((t) => (
                <span key={t} className="time-chip" style={{ gap: 6 }}>
                  {t}
                  <button type="button" aria-label={`Xóa giờ ${t}`} onClick={() => removeTime(t)}
                    style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, display: "inline-flex" }}>
                    <Icon name="cross" size={12} />
                  </button>
                </span>
              ))}
            </div>
          ) : <p className={css.small}>Chưa có giờ xuất bến. Nhập thông số bên trái và bấm “Tạo danh sách giờ”.</p>}

          <div className={css.footerActions}>
            <Link to={`/admin/data?tab=schedules&route=${routeId}`} className="btn btn-secondary" style={{ color: "var(--ink)" }}>Hủy</Link>
            <button type="submit" className="btn btn-primary" disabled={save.isPending}>
              {save.isPending ? "Đang lưu…" : "Lưu lịch chạy"}
            </button>
          </div>
        </section>
      </form>
    </>
  );
}
