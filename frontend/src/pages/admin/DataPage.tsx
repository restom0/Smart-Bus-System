import { useDeferredValue, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent } from "react";
import { Link, useLocation, useSearchParams } from "react-router";

import { Icon } from "../../components/Icon";
import {
  Alert, DataView, Dialog, EmptyState, ErrorAlert, RouteBadge, SearchField, Spinner, StatusBadge,
} from "../../components/ui";
import {
  useAdminRoute, useAdminRoutes, useAdminStations, useImportStations, useSaveStation, useSetRouteStatus,
  useSetStationStatus, useStationReferences,
} from "../../lib/adminQueries";
import { ApiError } from "../../lib/api";
import { dateTime } from "../../lib/format";
import type { AdminRouteRow, AdminStationRow, AdminStop, RecordStatus } from "../../lib/types";
import css from "../console.module.css";

type Tab = "routes" | "stations" | "stops" | "schedules";

const TABS: { id: Tab; label: string }[] = [
  { id: "routes", label: "Tuyến" },
  { id: "stations", label: "Trạm" },
  { id: "stops", label: "Lộ trình theo chiều" },
  { id: "schedules", label: "Lịch chạy" },
];

/** UC-04 / FR-07: routes, stations, ordered stops per direction and timetables. */
export function DataPage() {
  const [params, setParams] = useSearchParams();
  const saved = (useLocation().state as { saved?: string } | null)?.saved;
  const tab = TABS.find((item) => item.id === params.get("tab"))?.id ?? "routes";
  return (
    <>
      <div className={css.header}>
        <h1 className="page-title">Dữ liệu xe buýt</h1>
        {tab === "routes" && (
          <Link to="/admin/routes/new" className="btn btn-primary"><Icon name="plus" />Thêm tuyến</Link>
        )}
      </div>
      {saved && <Alert tone="ok" title={`Đã lưu tuyến ${saved}`}>Bus user thấy dữ liệu mới ngay khi tra cứu.</Alert>}
      <div className={css.tabs} role="tablist" aria-label="Loại dữ liệu">
        {TABS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={item.id === tab}
            className={`${css.tab} ${item.id === tab ? css.tabActive : ""}`}
            onClick={() => setParams({ tab: item.id }, { replace: true })}>
            {item.label}
          </button>
        ))}
      </div>
      {tab === "routes" && <RoutesTab />}
      {tab === "stations" && <StationsTab />}
      {(tab === "stops" || tab === "schedules") && <RouteDataTab mode={tab} />}
    </>
  );
}

function StatusFilter({ value, onChange }: { value: RecordStatus | ""; onChange: (value: RecordStatus | "") => void }) {
  return (
    <label className={css.inlineLabel}>
      Trạng thái
      <select className="select" value={value} onChange={(event) => onChange(event.target.value as RecordStatus | "")}>
        <option value="">Tất cả</option>
        <option value="ACTIVE">Đang hoạt động</option>
        <option value="INACTIVE">Ngừng sử dụng</option>
      </select>
    </label>
  );
}

function RoutesTab() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<RecordStatus | "">("");
  const routes = useAdminRoutes(useDeferredValue(query));
  const setRouteStatus = useSetRouteStatus();
  const [confirming, setConfirming] = useState<AdminRouteRow | null>(null);
  const rows = (routes.data ?? []).filter((route) => !status || route.status === status);

  const actions = (route: AdminRouteRow) => (
    <span className={css.actions}>
      <Link to={`/admin/routes/${route.id}`} className={css.linkButton}>Sửa</Link>
      {route.status === "ACTIVE" ? (
        <button type="button" className={`${css.linkButton} ${css.linkDanger}`} onClick={() => setConfirming(route)}>
          Ngừng sử dụng
        </button>
      ) : (
        <button type="button" className={css.linkButton} disabled={setRouteStatus.isPending}
          onClick={() => setRouteStatus.mutate({ id: route.id, active: true })}>
          Dùng lại
        </button>
      )}
    </span>
  );

  return (
    <>
      <div className={css.toolbar}>
        <SearchField label="Tìm tuyến" placeholder="Tìm mã hoặc tên tuyến" value={query} onChange={setQuery} />
        <StatusFilter value={status} onChange={setStatus} />
      </div>
      <ErrorAlert error={routes.error ?? setRouteStatus.error} />
      {routes.isPending ? <Spinner /> : (
        <DataView
          rows={rows}
          rowKey={(route) => route.id}
          empty={<EmptyState icon="route" title="Không có tuyến phù hợp" />}
          columns={[
            { header: "Mã tuyến", width: "110px", cell: (route) => <span className={css.code}>{route.code}</span> },
            { header: "Tên tuyến", cell: (route) => route.name },
            {
              header: "Trạm đi / về",
              cell: (route) => <span className="mono">{route.outboundStops} / {route.inboundStops}</span>,
            },
            { header: "Trạng thái", cell: (route) => <StatusBadge active={route.status === "ACTIVE"} /> },
            { header: "Cập nhật", cell: (route) => <span className={`mono ${css.small}`}>{dateTime(route.updatedAt)}</span> },
            { header: "Thao tác", align: "right", cell: actions },
          ]}
          card={(route) => (
            <>
              <div className="spread">
                <span className="row"><RouteBadge code={route.code} small /><strong>{route.name}</strong></span>
                <StatusBadge active={route.status === "ACTIVE"} />
              </div>
              <div className={css.small}>
                Trạm đi / về <span className="mono">{route.outboundStops} / {route.inboundStops}</span>
                {" · "}Cập nhật <span className="mono">{dateTime(route.updatedAt)}</span>
              </div>
              {actions(route)}
            </>
          )}
        />
      )}
      {confirming && (
        <Dialog danger title={`Ngừng sử dụng tuyến ${confirming.code}?`} subtitle={confirming.name}
          onClose={() => setConfirming(null)}>
          <p style={{ fontSize: 14 }}>
            Tuyến sẽ không còn hiển thị với Bus user. Bản ghi tuyến, lộ trình và lịch chạy vẫn được giữ trong cơ sở dữ liệu.
          </p>
          <div className={css.footerActions}>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirming(null)}>Hủy</button>
            <button type="button" className="btn btn-danger" disabled={setRouteStatus.isPending}
              onClick={() => setRouteStatus.mutate({ id: confirming.id, active: false }, { onSuccess: () => setConfirming(null) })}>
              Xác nhận ngừng sử dụng
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function StationsTab() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<RecordStatus | "">("");
  const stations = useAdminStations(useDeferredValue(query));
  const setStationStatus = useSetStationStatus();
  const importStations = useImportStations();
  const fileInput = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<AdminStationRow | "new" | null>(null);
  const [deactivating, setDeactivating] = useState<AdminStationRow | null>(null);
  const rows = (stations.data ?? []).filter((station) => !status || station.status === status);

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) importStations.mutate(file);
    event.target.value = "";
  };

  const actions = (station: AdminStationRow) => (
    <span className={css.actions}>
      <button type="button" className={css.linkButton} onClick={() => setEditing(station)}>Sửa</button>
      {station.status === "ACTIVE" ? (
        <button type="button" className={`${css.linkButton} ${css.linkDanger}`} onClick={() => setDeactivating(station)}>
          Ngừng sử dụng
        </button>
      ) : (
        <button type="button" className={css.linkButton} disabled={setStationStatus.isPending}
          onClick={() => setStationStatus.mutate({ id: station.id, active: true })}>
          Dùng lại
        </button>
      )}
    </span>
  );

  const imported = importStations.data;
  return (
    <>
      <div className="spread">
        <div className={css.toolbar} style={{ flex: "1 1 480px" }}>
          <SearchField label="Tìm trạm" placeholder="Tìm mã, tên hoặc địa chỉ trạm" value={query} onChange={setQuery} />
          <StatusFilter value={status} onChange={setStatus} />
        </div>
        <div className="row">
          <input ref={fileInput} type="file" accept=".csv,text/csv" hidden onChange={onFile} />
          <button type="button" className="btn btn-secondary" disabled={importStations.isPending}
            onClick={() => fileInput.current?.click()}>
            <Icon name="upload" />{importStations.isPending ? "Đang nhập…" : "Nhập trạm từ CSV"}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
            <Icon name="plus" />Thêm trạm
          </button>
        </div>
      </div>
      <p className={css.small}>File CSV trạm gồm các cột code (mã trạm, không trùng), name, address, lat, lng.</p>
      {imported && (
        <Alert tone={imported.status === "FAILED" ? "bad" : imported.errorCount > 0 ? "warn" : "ok"}
          title={imported.status === "FAILED" ? "Không nhập được file trạm"
            : `Đã nhận ${imported.receivedCount} dòng từ ${imported.source}`}>
          {imported.errorCount > 0 ? (
            <>
              {imported.errorCount} bản ghi lỗi không được đưa vào dữ liệu tra cứu.{" "}
              <Link to={`/admin/imports?id=${imported.id}`}>Xem chi tiết lỗi</Link>
            </>
          ) : "Mọi dòng hợp lệ đã được thêm."}
        </Alert>
      )}
      <ErrorAlert error={stations.error ?? setStationStatus.error ?? importStations.error} />
      {stations.isPending ? <Spinner /> : (
        <DataView
          rows={rows}
          rowKey={(station) => station.id}
          empty={<EmptyState icon="pin" title="Không có trạm phù hợp" />}
          columns={[
            { header: "Mã trạm", width: "100px", cell: (station) => <span className={css.code}>{station.code}</span> },
            {
              header: "Tên trạm",
              cell: (station) => (
                <span className="stack" style={{ gap: 2 }}>
                  {station.name}
                  {station.address && <span className={css.small}>{station.address}</span>}
                </span>
              ),
            },
            { header: "Tuyến đi qua", cell: (station) => <RouteCodes codes={station.routeCodes} limit={6} /> },
            {
              header: "Tọa độ",
              cell: (station) => <span className={`mono ${css.small}`}>{station.lat.toFixed(5)}, {station.lng.toFixed(5)}</span>,
            },
            { header: "Trạng thái", cell: (station) => <StatusBadge active={station.status === "ACTIVE"} /> },
            { header: "Thao tác", align: "right", cell: actions },
          ]}
          card={(station) => (
            <>
              <div className="spread">
                <strong>{station.name}</strong>
                <StatusBadge active={station.status === "ACTIVE"} />
              </div>
              <div className={css.small}>
                <span className="mono">{station.code}</span>{station.address ? ` · ${station.address}` : ""}
              </div>
              <div className={css.small}>
                Tuyến đi qua: <RouteCodes codes={station.routeCodes} />
              </div>
              <div className={`mono ${css.small}`}>{station.lat.toFixed(5)}, {station.lng.toFixed(5)}</div>
              {actions(station)}
            </>
          )}
        />
      )}
      {(stations.data?.length ?? 0) >= 200 && <p className={css.small}>Hiển thị 200 trạm đầu tiên. Nhập tên trạm để tìm chính xác.</p>}
      {editing && <StationDialog station={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {deactivating && <DeactivateStationDialog station={deactivating} onClose={() => setDeactivating(null)} />}
    </>
  );
}

/** "01 · 03 · 18" as in the design; a long list ends with +N and the full list is in the tooltip. */
function RouteCodes({ codes, limit }: { codes: string[]; limit?: number }) {
  if (codes.length === 0) return <span className={css.small}>Chưa có tuyến</span>;
  const shown = limit ? codes.slice(0, limit) : codes;
  const hidden = codes.length - shown.length;
  return (
    <span className="mono" style={{ fontSize: 13, fontWeight: 500 }} title={hidden > 0 ? codes.join(" · ") : undefined}>
      {shown.join(" · ")}
      {hidden > 0 && (
        <>
          <span className={css.small}> +{hidden}</span>
          <span className="sr-only">, tất cả: {codes.join(", ")}</span>
        </>
      )}
    </span>
  );
}

function numberOrNull(value: string): number | null {
  const parsed = Number(value.trim().replace(",", "."));
  return value.trim() === "" || Number.isNaN(parsed) ? null : parsed;
}

function StationDialog({ station, onClose }: { station: AdminStationRow | null; onClose: () => void }) {
  const save = useSaveStation(station?.id ?? null);
  const [code, setCode] = useState(station?.code ?? "");
  const [name, setName] = useState(station?.name ?? "");
  const [address, setAddress] = useState(station?.address ?? "");
  const [lat, setLat] = useState(station ? String(station.lat) : "");
  const [lng, setLng] = useState(station ? String(station.lng) : "");
  const issue = (field: string) => (save.error instanceof ApiError ? save.error.fieldError(field) : undefined);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({ code, name, address, lat: numberOrNull(lat), lng: numberOrNull(lng) }, { onSuccess: onClose });
  };

  return (
    <Dialog title={station ? `Sửa trạm ${station.name}` : "Thêm trạm"} onClose={onClose}>
      <form className="stack" onSubmit={submit} noValidate>
        {save.error instanceof ApiError && save.error.errors.length > 0 && (
          <Alert tone="bad" title={save.error.message}>Dữ liệu đã nhập được giữ nguyên để sửa.</Alert>
        )}
        {save.error && !(save.error instanceof ApiError && save.error.errors.length > 0) && <ErrorAlert error={save.error} />}
        <label className="field">
          Mã trạm
          <input className="input mono" value={code} onChange={(e) => setCode(e.target.value)} maxLength={32}
            aria-invalid={Boolean(issue("code"))} placeholder="Q1 029" />
          {issue("code") && <span className="field-error">{issue("code")}</span>}
        </label>
        <label className="field">
          Tên trạm
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={Boolean(issue("name"))} />
          {issue("name") && <span className="field-error">{issue("name")}</span>}
        </label>
        <label className="field">
          Địa chỉ
          <input className="input" value={address} onChange={(e) => setAddress(e.target.value)}
            aria-invalid={Boolean(issue("address"))} />
          {issue("address") && <span className="field-error">{issue("address")}</span>}
        </label>
        <div className="grid-auto" style={{ "--min": "160px" } as CSSProperties}>
          <label className="field">
            Vĩ độ
            <input className="input mono" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)}
              aria-invalid={Boolean(issue("lat"))} placeholder="10.7769" />
            {issue("lat") && <span className="field-error">{issue("lat")}</span>}
          </label>
          <label className="field">
            Kinh độ
            <input className="input mono" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)}
              aria-invalid={Boolean(issue("lng"))} placeholder="106.7009" />
            {issue("lng") && <span className="field-error">{issue("lng")}</span>}
          </label>
        </div>
        <div className={css.footerActions}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>Hủy</button>
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>Lưu trạm</button>
        </div>
      </form>
    </Dialog>
  );
}

function DeactivateStationDialog({ station, onClose }: { station: AdminStationRow; onClose: () => void }) {
  const references = useStationReferences(station.id);
  const setStatus = useSetStationStatus();
  const routes = references.data?.routes ?? [];
  return (
    <Dialog danger title={`Ngừng sử dụng trạm ${station.name}?`} onClose={onClose}
      subtitle={references.isPending ? "Đang kiểm tra lộ trình tham chiếu…"
        : routes.length > 0 ? `Trạm đang được ${routes.length} lộ trình tham chiếu.`
          : "Không có lộ trình nào tham chiếu trạm này."}>
      {routes.length > 0 && (
        <ul className={`${css.issues} ${css.refs}`}>
          {routes.map((route) => (
            <li key={`${route.routeId}-${route.direction}-${route.seq}`}>
              <RouteBadge code={route.code} small />
              <span>{route.directionLabel} · thứ tự {route.seq}</span>
            </li>
          ))}
        </ul>
      )}
      <ErrorAlert error={references.error ?? setStatus.error} />
      <p style={{ fontSize: 14 }}>
        Trạm sẽ không còn hiển thị với Bus user. Bản ghi trạm vẫn được giữ trong cơ sở dữ liệu.
      </p>
      <div className={css.footerActions}>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Hủy</button>
        <button type="button" className="btn btn-danger" disabled={setStatus.isPending || references.isPending}
          onClick={() => setStatus.mutate({ id: station.id, active: false }, { onSuccess: onClose })}>
          Xác nhận ngừng sử dụng
        </button>
      </div>
    </Dialog>
  );
}

/** Read-only view of one route's stops or timetable; editing happens in the route form. */
function RouteDataTab({ mode }: { mode: "stops" | "schedules" }) {
  const [params, setParams] = useSearchParams();
  const routes = useAdminRoutes("");
  const selected = Number(params.get("route")) || routes.data?.[0]?.id;
  const route = useAdminRoute(selected);
  const directions = route.data
    ? [
      { label: "Lượt đi", stops: route.data.outbound, departures: route.data.outboundDepartures },
      { label: "Lượt về", stops: route.data.inbound, departures: route.data.inboundDepartures },
    ]
    : [];

  return (
    <>
      <div className="spread">
        <label className={css.inlineLabel}>
          Tuyến
          <select className="select" style={{ width: "min(420px, 70vw)" }} value={selected ?? ""}
            onChange={(event) => setParams({ tab: mode, route: event.target.value }, { replace: true })}>
            {routes.data?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.code} · {item.name}{item.status === "INACTIVE" ? " (ngừng sử dụng)" : ""}
              </option>
            ))}
          </select>
        </label>
        {selected && (
          <Link to={`/admin/routes/${selected}`} className="btn btn-secondary">
            <Icon name="edit" />{mode === "stops" ? "Sửa lộ trình" : "Sửa lịch chạy"}
          </Link>
        )}
      </div>
      <ErrorAlert error={routes.error ?? route.error} />
      {route.isPending && selected ? <Spinner /> : (
        <div className={css.columns}>
          {directions.map((direction) => (
            <section key={direction.label} className="card">
              <div className="spread">
                <h2 className={css.cardTitle}>{direction.label}</h2>
                <span className={css.small}>
                  {mode === "stops" ? `${direction.stops.length} trạm` : `${direction.departures.length} chuyến`}
                </span>
              </div>
              {mode === "stops" ? <StopList stops={direction.stops} /> : direction.departures.length > 0 ? (
                <div className="row" style={{ gap: 6 }}>
                  {direction.departures.map((time) => <span key={time} className="time-chip">{time}</span>)}
                </div>
              ) : <span className={css.small}>Chưa có lịch chạy.</span>}
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function StopList({ stops }: { stops: AdminStop[] }) {
  if (stops.length === 0) return <span className={css.small}>Chưa có trạm.</span>;
  return (
    <ol className={css.list}>
      {stops.map((stop) => (
        <li key={stop.seq} className={css.listItem}>
          <span className="chip" style={{ minWidth: 34, justifyContent: "center" }}>{stop.seq}</span>
          <span style={{ flex: 1, minWidth: 0 }}>{stop.name}</span>
          {!stop.active && <span className="badge badge-muted">Ngừng sử dụng</span>}
        </li>
      ))}
    </ol>
  );
}
