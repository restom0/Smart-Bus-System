import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { Icon } from "../../components/Icon";
import { TransitMap } from "../../components/TransitMap";
import { Alert, ErrorAlert, Spinner, usePageTitle } from "../../components/ui";
import { useAdminRoute, useAdminStations, useUpdateRouteStops } from "../../lib/adminQueries";
import type { AdminStop } from "../../lib/types";
import css from "../console.module.css";

interface EditableStop {
  key: number;
  stationId: number;
  name: string;
  active: boolean;
}

/** UC-04: Dedicated per-direction route stops editor with drag + keyboard reorder and map preview (A4). */
export function RouteStopsEditorPage() {
  const { routeId, direction } = useParams();
  const id = Number(routeId);
  const dir = Number(direction) === 1 ? 1 : 0;
  const route = useAdminRoute(id);
  const dirLabel = dir === 0 ? "Lượt đi" : "Lượt về";
  usePageTitle(route.data ? `Lộ trình tuyến ${route.data.code} (${dirLabel})` : "Sửa lộ trình theo chiều");

  if (route.isPending) return <Spinner />;
  if (route.error || !route.data) return <ErrorAlert error={route.error} onRetry={() => void route.refetch()} />;

  const initial = dir === 0 ? route.data.outbound : route.data.inbound;
  return (
    <StopsEditorForm
      key={`${id}-${dir}`}
      routeId={id}
      routeCode={route.data.code}
      routeName={route.data.name}
      direction={dir}
      dirLabel={dirLabel}
      initial={initial}
    />
  );
}

function StopsEditorForm({ routeId, routeCode, routeName, direction, dirLabel, initial }: {
  routeId: number;
  routeCode: string;
  routeName: string;
  direction: number;
  dirLabel: string;
  initial: AdminStop[];
}) {
  const navigate = useNavigate();
  const save = useUpdateRouteStops(routeId, direction);
  const [search, setSearch] = useState("");
  const stations = useAdminStations(search, true);
  const [stops, setStops] = useState<EditableStop[]>(() =>
    initial.map((s, i) => ({ key: i + 1, stationId: s.stationId, name: s.name, active: s.active })),
  );
  const [dragIndex, setDragIndex] = useState<number | null>(null);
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

  const move = (from: number, to: number) => {
    if (to < 0 || to >= stops.length || from === to) return;
    const next = [...stops];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setStops(next);
    setDirty(true);
  };

  const remove = (index: number) => {
    setStops(stops.filter((_, i) => i !== index));
    setDirty(true);
  };

  const addStation = (stationId: number, name: string, active: boolean) => {
    const key = stops.reduce((m, s) => Math.max(m, s.key), 0) + 1;
    setStops([...stops, { key, stationId, name, active }]);
    setDirty(true);
  };

  const mapStops = useMemo(() => {
    const byId = new Map((stations.data ?? []).map((s) => [s.id, s]));
    return stops
      .map((s) => byId.get(s.stationId))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng }));
  }, [stops, stations.data]);

  const mapPath = useMemo<[number, number][]>(() => mapStops.map((s) => [s.lat, s.lng]), [mapStops]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      stops.map((s, index) => ({ seq: index + 1, stationId: s.stationId })),
      {
        onSuccess: () => {
          setDirty(false);
          navigate(`/admin/data?tab=stops&route=${routeId}`);
        },
      },
    );
  };

  return (
    <>
      <nav className={css.breadcrumb} aria-label="Đường dẫn">
        <Link to="/admin/data?tab=stops">Dữ liệu xe buýt</Link>
        <span>/</span>
        <span>Lộ trình tuyến {routeCode} · {dirLabel}</span>
      </nav>
      <div className={css.header}>
        <div>
          <h1 className="page-title">Lộ trình tuyến {routeCode} · {dirLabel}</h1>
          <p className={css.subtitle}>{routeName}</p>
        </div>
      </div>

      <form className={css.columns} onSubmit={submit}>
        <section className="card">
          <div className="spread">
            <h2 className={css.cardTitle}>Danh sách trạm ({stops.length})</h2>
            <span className={css.small}>Kéo thả hoặc dùng nút Lên / Xuống</span>
          </div>
          <ErrorAlert error={save.error} />
          {stops.length < 2 && (
            <Alert tone="warn" title="Lộ trình cần ít nhất 2 trạm để lưu" />
          )}
          <ol className={css.list}>
            {stops.map((stop, index) => (
              <li
                key={stop.key}
                className={css.listItem}
                draggable
                onDragStart={() => setDragIndex(index)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null) move(dragIndex, index);
                  setDragIndex(null);
                }}
              >
                <span className="chip mono" style={{ minWidth: 34, justifyContent: "center" }}>{index + 1}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  {stop.name}
                  {!stop.active && <span className="badge badge-muted" style={{ marginLeft: 8 }}>Ngừng sử dụng</span>}
                </span>
                <span className="row" style={{ gap: 4 }}>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={index === 0}
                    aria-label={`Di chuyển trạm ${stop.name} lên`} onClick={() => move(index, index - 1)}>
                    ↑
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={index === stops.length - 1}
                    aria-label={`Di chuyển trạm ${stop.name} xuống`} onClick={() => move(index, index + 1)}>
                    ↓
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm"
                    aria-label={`Xóa trạm ${stop.name}`} onClick={() => remove(index)}>
                    <Icon name="cross" size={16} />
                  </button>
                </span>
              </li>
            ))}
          </ol>

          <div className="stack" style={{ gap: 8, paddingTop: 8, borderTop: "1px solid var(--row-line)" }}>
            <label className="field">
              Thêm trạm vào cuối lộ trình
              <input className="input" value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm mã hoặc tên trạm để thêm…" />
            </label>
            <ul className={css.list} style={{ maxHeight: 200, overflowY: "auto" }}>
              {(stations.data ?? []).slice(0, 12).map((s) => (
                <li key={s.id} className={css.listItem}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <strong>{s.name}</strong> <span className={`mono ${css.small}`}>({s.code})</span>
                  </span>
                  <button type="button" className="btn btn-secondary btn-sm"
                    onClick={() => addStation(s.id, s.name, s.status === "ACTIVE")}>
                    <Icon name="plus" size={14} />Thêm
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className={css.footerActions}>
            <Link to={`/admin/data?tab=stops&route=${routeId}`} className="btn btn-secondary" style={{ color: "var(--ink)" }}>Hủy</Link>
            <button type="submit" className="btn btn-primary" disabled={save.isPending || stops.length < 2}>
              {save.isPending ? "Đang lưu…" : "Lưu lộ trình"}
            </button>
          </div>
        </section>

        <section className="card" style={{ minHeight: 420 }}>
          <h2 className={css.cardTitle}>Xem trước bản đồ</h2>
          <div style={{ flex: 1, minHeight: 360, borderRadius: "var(--radius-control)", overflow: "hidden" }}>
            <TransitMap label={`Xem trước lộ trình tuyến ${routeCode}`} routeStops={mapStops} path={mapPath} />
          </div>
        </section>
      </form>
    </>
  );
}
