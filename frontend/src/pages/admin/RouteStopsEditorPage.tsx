import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { Icon } from "../../components/Icon";
import { Alert, ErrorAlert, Spinner, usePageTitle } from "../../components/ui";
import { useAdminRoute, useAdminRoutes, useAdminStations, useUpdateRouteStops } from "../../lib/adminQueries";
import type { AdminRouteDetail, AdminStop } from "../../lib/types";
import css from "../console.module.css";
import { DirectionPartDanger, partActive } from "./DirectionPartStatus";
import styles from "./RouteDirectionEditor.module.css";

interface EditableStop {
  key: number;
  stationId: number;
  name: string;
  active: boolean;
}

export const DIRECTION_LABELS = ["Lượt đi", "Lượt về"];

/** Figma "Thêm lộ trình" (88-4550): route + direction on the left, ordered stops on the right. */
export function RouteStopsEditorPage() {
  const { routeId, direction } = useParams();
  const id = routeId ? Number(routeId) : 0;
  const dir = Number(direction) === 1 ? 1 : 0;
  const route = useAdminRoute(id || undefined);
  usePageTitle(route.data ? `Lộ trình tuyến ${route.data.code} (${DIRECTION_LABELS[dir]})` : "Thêm lộ trình");

  if (id && route.isPending) return <Spinner />;
  if (id && (route.error || !route.data)) return <ErrorAlert error={route.error} onRetry={() => void route.refetch()} />;

  return (
    <StopsEditorForm
      key={`${id}-${dir}`}
      route={id ? route.data ?? null : null}
      direction={dir}
      initial={!route.data ? [] : dir === 0 ? route.data.outbound : route.data.inbound}
    />
  );
}

/** Tuyến and Chiều pickers shared by the route-stop and schedule editors; changing them opens that direction. */
export function RouteDirectionPicker({ route, direction, segment, describe }: {
  route: AdminRouteDetail | null;
  direction: number;
  segment: "stops" | "schedules";
  describe?: (route: AdminRouteDetail, direction: number) => string;
}) {
  const navigate = useNavigate();
  const routes = useAdminRoutes("");
  const open = (routeId: number, dir: number) => navigate(`/admin/routes/${routeId}/${segment}/${dir}`, { replace: true });
  return (
    <>
      <label className="field">
        Tuyến
        <select className="input" value={route?.id ?? ""} onChange={(e) => open(Number(e.target.value), direction)}>
          {!route && <option value="">Chọn tuyến</option>}
          {(routes.data ?? []).map((item) => (
            <option key={item.id} value={item.id}>{item.code} · {item.name}</option>
          ))}
        </select>
      </label>
      <label className="field">
        Chiều
        <select className="input" value={direction} disabled={!route}
          onChange={(e) => route && open(route.id, Number(e.target.value))}>
          {DIRECTION_LABELS.map((label, index) => (
            <option key={label} value={index}>{route && describe ? describe(route, index) : label}</option>
          ))}
        </select>
      </label>
    </>
  );
}

export function directionEndpoints(route: AdminRouteDetail, direction: number) {
  const stops = direction === 0 ? route.outbound : route.inbound;
  const label = DIRECTION_LABELS[direction];
  return stops.length ? `${label} · ${stops[0].name} → ${stops[stops.length - 1].name}` : label;
}

function StopsEditorForm({ route, direction, initial }: {
  route: AdminRouteDetail | null;
  direction: number;
  initial: AdminStop[];
}) {
  const navigate = useNavigate();
  const save = useUpdateRouteStops(route?.id ?? 0, direction);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const stations = useAdminStations(search, true);
  const [stops, setStops] = useState<EditableStop[]>(() =>
    initial.map((s, i) => ({ key: i + 1, stationId: s.stationId, name: s.name, active: s.active })),
  );
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const back = "/admin/data?tab=stops";

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const update = (next: EditableStop[]) => {
    setStops(next);
    setDirty(true);
  };

  const move = (from: number, to: number) => {
    if (to < 0 || to >= stops.length || from === to) return;
    const next = [...stops];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    update(next);
  };

  const addStation = (stationId: number, name: string, active: boolean) => {
    const key = stops.reduce((m, s) => Math.max(m, s.key), 0) + 1;
    update([...stops, { key, stationId, name, active }]);
    setSearch("");
    setAdding(false);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!route) return;
    save.mutate(stops.map((s, index) => ({ seq: index + 1, stationId: s.stationId })), {
      onSuccess: () => {
        setDirty(false);
        navigate(back, { state: { saved: `${route.code} · ${DIRECTION_LABELS[direction]}`, kind: "stops" } });
      },
    });
  };

  const locked = !partActive(route, direction, "stops");
  const title = locked ? "Xem lộ trình" : initial.length ? "Sửa lộ trình" : "Thêm lộ trình";
  return (
    <form className="stack" onSubmit={submit}>
      <nav className={css.breadcrumb} aria-label="Đường dẫn">
        <Link to="/admin/data">Dữ liệu xe buýt</Link>
        <span>/</span>
        <Link to={back}>Lộ trình theo chiều</Link>
        <span>/</span>
        <span>{title}</span>
      </nav>
      <h1 className="page-title">{route && initial.length ? `${title} ${route.code} · ${DIRECTION_LABELS[direction]}` : title}</h1>

      <div className={css.columns}>
        <section className="card">
          <h2 className={css.cardTitle}>Thông tin lộ trình</h2>
          <RouteDirectionPicker route={route} direction={direction} segment="stops" describe={directionEndpoints} />
          <div className={styles.twoCols}>
            <label className="field">
              Trạng thái
              <input className="input" readOnly
                value={!route ? "—" : route.status === "ACTIVE" && !locked ? "Đang hoạt động" : "Ngừng sử dụng"} />
            </label>
            <label className="field">
              Áp dụng từ
              <input className="input" readOnly value="Ngay khi lưu" />
            </label>
          </div>
        </section>

        <section className="card">
          <h2 className={css.cardTitle}>Trạm dừng theo thứ tự</h2>
          <ErrorAlert error={save.error} />
          {stops.length === 1 && <Alert tone="warn" title="Lộ trình cần ít nhất 2 trạm để lưu" />}
          {stops.length > 0 && <div className={styles.stopHead}><span>Thứ tự</span><span>Trạm</span></div>}
          <ol className={styles.stops}>
            {stops.map((stop, index) => (
              <li
                key={stop.key}
                className={styles.stopRow}
                draggable={!locked}
                onDragStart={() => setDragIndex(index)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null) move(dragIndex, index);
                  setDragIndex(null);
                }}
              >
                <span className={styles.seq}>{index + 1}</span>
                <span className={styles.stopName} tabIndex={0} title="Kéo thả hoặc dùng phím ↑ ↓ để đổi thứ tự"
                  aria-label={`Trạm ${index + 1}: ${stop.name}. Phím mũi tên lên hoặc xuống để đổi thứ tự`}
                  onKeyDown={(e) => {
                    if (!locked && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
                      e.preventDefault();
                      move(index, index + (e.key === "ArrowUp" ? -1 : 1));
                    }
                  }}>
                  {stop.name}
                  {!stop.active && <span className="badge badge-muted">Ngừng sử dụng</span>}
                </span>
                {!locked && (
                  <button type="button" className={styles.remove} aria-label={`Xóa trạm ${stop.name}`}
                    onClick={() => update(stops.filter((_, i) => i !== index))}>
                    <Icon name="cross" size={16} />
                  </button>
                )}
              </li>
            ))}
          </ol>

          {adding ? (
            <div className="stack" style={{ gap: 8 }}>
              <input className="input" autoFocus value={search} onChange={(e) => setSearch(e.target.value)}
                aria-label="Tìm trạm để thêm" placeholder="Tìm mã hoặc tên trạm…" />
              <ul className={styles.picker}>
                {(stations.data ?? []).slice(0, 12).map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => addStation(s.id, s.name, s.status === "ACTIVE")}>
                      <span>{s.name}</span> <span className={`mono ${css.small}`}>{s.code}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div>
              <button type="button" className="btn btn-secondary btn-sm" disabled={!route || locked} onClick={() => setAdding(true)}>
                <Icon name="plus" size={14} />Thêm trạm
              </button>
            </div>
          )}
        </section>
      </div>

      <div className={css.footerActions}>
        <Link to={back} className="btn btn-secondary" style={{ color: "var(--ink)" }}>Hủy</Link>
        <button type="submit" className="btn btn-primary" disabled={!route || locked || save.isPending || stops.length === 1}>
          {save.isPending ? "Đang lưu…" : "Lưu lộ trình"}
        </button>
      </div>
      {route && initial.length > 0 && <DirectionPartDanger route={route} direction={direction} part="stops" back={back} />}
    </form>
  );
}
