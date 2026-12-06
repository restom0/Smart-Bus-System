import { useDeferredValue, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Link, useLocation, useSearchParams } from "react-router";

import { Icon } from "../../components/Icon";
import {
  Alert, DataView, EmptyState, ErrorAlert, RouteBadge, SearchField, Spinner, StatusBadge, usePageTitle,
} from "../../components/ui";
import { useAdminRoutes, useAdminStations, useImportStations } from "../../lib/adminQueries";
import { dateTime } from "../../lib/format";
import type { AdminRouteRow, AdminStationRow, RecordStatus } from "../../lib/types";
import css from "../console.module.css";

type Tab = "routes" | "stations" | "stops" | "schedules";
type SortDir = "asc" | "desc";

const PAGE_SIZE = 25;

const TABS: { id: Tab; label: string }[] = [
  { id: "routes", label: "Tuyến" },
  { id: "stations", label: "Trạm" },
  { id: "stops", label: "Lộ trình theo chiều" },
  { id: "schedules", label: "Lịch chạy" },
];

/** UC-04 / FR-07: routes, stations, ordered stops per direction and timetables. */
export function DataPage() {
  usePageTitle("Dữ liệu xe buýt");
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
      {saved && <Alert tone="ok" title={`Đã lưu tuyến ${saved}`}>Hành khách thấy dữ liệu mới ngay khi tra cứu.</Alert>}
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

function Pagination({ page, total, onChange }: { page: number; total: number; onChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages <= 1) return null;
  const start = page * PAGE_SIZE + 1;
  const end = Math.min(total, (page + 1) * PAGE_SIZE);
  return (
    <div className="spread" style={{ paddingTop: 4 }}>
      <span className={`mono ${css.small}`}>
        Hiển thị {start}–{end} / {total}
      </span>
      <span className="row" style={{ gap: 8 }}>
        <button type="button" className="btn btn-secondary btn-sm" disabled={page <= 0} onClick={() => onChange(page - 1)}>
          Trang trước
        </button>
        <span className={`mono ${css.small}`}>{page + 1} / {pages}</span>
        <button type="button" className="btn btn-secondary btn-sm" disabled={page >= pages - 1} onClick={() => onChange(page + 1)}>
          Trang sau
        </button>
      </span>
    </div>
  );
}

function RoutesTab() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<RecordStatus | "">("");
  const [sortBy, setSortBy] = useState<"code" | "name" | "updatedAt">("code");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [page, setPage] = useState(0);
  const routes = useAdminRoutes(useDeferredValue(query));

  const toggleSort = (field: "code" | "name" | "updatedAt") => {
    if (sortBy === field) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortBy(field);
      setSortDir("asc");
    }
    setPage(0);
  };

  const rows = useMemo(() => {
    const filtered = (routes.data ?? []).filter((route) => !status || route.status === status);
    const mult = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortBy === "updatedAt") return a.updatedAt.localeCompare(b.updatedAt) * mult;
      if (sortBy === "name") return a.name.localeCompare(b.name, "vi") * mult;
      return a.code.localeCompare(b.code, "vi", { numeric: true }) * mult;
    });
  }, [routes.data, status, sortBy, sortDir]);

  const pageRows = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const ariaSort = (field: "code" | "name" | "updatedAt"): "ascending" | "descending" | "none" =>
    sortBy === field ? (sortDir === "asc" ? "ascending" : "descending") : "none";

  const actions = (route: AdminRouteRow) => (
    <span className={css.actions}>
      <Link to={`/admin/routes/${route.id}`} className={css.linkButton}>Sửa</Link>
      <Link to={`/routes/${route.id}`} className={css.linkButton}>Xem</Link>
    </span>
  );

  return (
    <>
      <div className={css.toolbar}>
        <SearchField label="Tìm tuyến" placeholder="Tìm mã hoặc tên tuyến" value={query} onChange={(v) => { setQuery(v); setPage(0); }} />
        <StatusFilter value={status} onChange={(v) => { setStatus(v); setPage(0); }} />
      </div>
      <ErrorAlert error={routes.error} onRetry={() => void routes.refetch()} />
      {routes.isPending ? <Spinner /> : (
        <>
          <DataView
            caption="Danh sách tuyến xe buýt"
            rows={pageRows}
            rowKey={(route) => route.id}
            empty={<EmptyState icon="route" title="Không có tuyến phù hợp" />}
            columns={[
              {
                header: (
                  <button type="button" className={css.linkButton} style={{ color: "inherit" }} onClick={() => toggleSort("code")}>
                    Mã tuyến {sortBy === "code" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                ),
                width: "120px",
                ariaSort: ariaSort("code"),
                cell: (route) => <span className={css.code}>{route.code}</span>,
              },
              {
                header: (
                  <button type="button" className={css.linkButton} style={{ color: "inherit" }} onClick={() => toggleSort("name")}>
                    Tên {sortBy === "name" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                ),
                ariaSort: ariaSort("name"),
                cell: (route) => route.name,
              },
              {
                header: "Trạm đi/về",
                cell: (route) => <span className="mono">{route.outboundStops} / {route.inboundStops}</span>,
              },
              { header: "Trạng thái", cell: (route) => <StatusBadge active={route.status === "ACTIVE"} /> },
              {
                header: (
                  <button type="button" className={css.linkButton} style={{ color: "inherit" }} onClick={() => toggleSort("updatedAt")}>
                    Cập nhật {sortBy === "updatedAt" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                ),
                ariaSort: ariaSort("updatedAt"),
                cell: (route) => <span className={`mono ${css.small}`}>{dateTime(route.updatedAt)}</span>,
              },
              { header: "Thao tác", align: "right", cell: actions },
            ]}
            card={(route) => (
              <>
                <div className="spread">
                  <span className="row"><RouteBadge code={route.code} small /><strong>{route.name}</strong></span>
                  <StatusBadge active={route.status === "ACTIVE"} />
                </div>
                <div className={css.small}>
                  Trạm đi/về <span className="mono">{route.outboundStops} / {route.inboundStops}</span>
                  {" · "}Cập nhật <span className="mono">{dateTime(route.updatedAt)}</span>
                </div>
                {actions(route)}
              </>
            )}
          />
          <Pagination page={page} total={rows.length} onChange={setPage} />
        </>
      )}
    </>
  );
}

function StationsTab() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<RecordStatus | "">("");
  const [sortBy, setSortBy] = useState<"code" | "name">("code");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [page, setPage] = useState(0);
  const stations = useAdminStations(useDeferredValue(query));
  const importStations = useImportStations();
  const fileInput = useRef<HTMLInputElement>(null);

  const toggleSort = (field: "code" | "name") => {
    if (sortBy === field) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortBy(field);
      setSortDir("asc");
    }
    setPage(0);
  };

  const rows = useMemo(() => {
    const filtered = (stations.data ?? []).filter((station) => !status || station.status === status);
    const mult = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) =>
      sortBy === "name"
        ? a.name.localeCompare(b.name, "vi") * mult
        : a.code.localeCompare(b.code, "vi", { numeric: true }) * mult,
    );
  }, [stations.data, status, sortBy, sortDir]);

  const pageRows = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const ariaSort = (field: "code" | "name"): "ascending" | "descending" | "none" =>
    sortBy === field ? (sortDir === "asc" ? "ascending" : "descending") : "none";

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) importStations.mutate(file);
    event.target.value = "";
  };

  const actions = (station: AdminStationRow) => (
    <span className={css.actions}>
      <Link to={`/admin/stations/${station.id}`} className={css.linkButton}>Sửa</Link>
      <Link to={`/stations/${station.id}`} className={css.linkButton}>Xem</Link>
    </span>
  );

  const imported = importStations.data;
  return (
    <>
      <div className="spread">
        <div className={css.toolbar} style={{ flex: "1 1 480px" }}>
          <SearchField label="Tìm trạm" placeholder="Tìm mã, tên hoặc địa chỉ trạm" value={query} onChange={(v) => { setQuery(v); setPage(0); }} />
          <StatusFilter value={status} onChange={(v) => { setStatus(v); setPage(0); }} />
        </div>
        <div className="row">
          <input ref={fileInput} type="file" accept=".csv,text/csv" hidden onChange={onFile} />
          <button type="button" className="btn btn-secondary" disabled={importStations.isPending}
            onClick={() => fileInput.current?.click()}>
            <Icon name="upload" />{importStations.isPending ? "Đang nhập…" : "Nhập trạm từ CSV"}
          </button>
          <Link to="/admin/stations/new" className="btn btn-primary">
            <Icon name="plus" />Thêm trạm
          </Link>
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
      <ErrorAlert error={stations.error ?? importStations.error} onRetry={() => void stations.refetch()} />
      {stations.isPending ? <Spinner /> : (
        <>
          <DataView
            caption="Danh sách trạm xe buýt"
            rows={pageRows}
            rowKey={(station) => station.id}
            empty={<EmptyState icon="pin" title="Không có trạm phù hợp" />}
            columns={[
              {
                header: (
                  <button type="button" className={css.linkButton} style={{ color: "inherit" }} onClick={() => toggleSort("code")}>
                    Mã trạm {sortBy === "code" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                ),
                width: "110px",
                ariaSort: ariaSort("code"),
                cell: (station) => <span className={css.code}>{station.code}</span>,
              },
              {
                header: (
                  <button type="button" className={css.linkButton} style={{ color: "inherit" }} onClick={() => toggleSort("name")}>
                    Tên trạm {sortBy === "name" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                ),
                ariaSort: ariaSort("name"),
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
          <Pagination page={page} total={rows.length} onChange={setPage} />
        </>
      )}
      {(stations.data?.length ?? 0) >= 200 && <p className={css.small}>Hiển thị 200 trạm đầu tiên. Nhập tên trạm để tìm chính xác.</p>}
    </>
  );
}

/** "01 · 03 · 18" as in the design; a long list ends with +N and the full list is in the tooltip. */
function RouteCodes({ codes, limit }: { codes: string[]; limit?: number }) {
  if (codes.length === 0) return <span className={css.small}>Chưa có tuyến</span>;
  const shown = limit ? codes.slice(0, limit) : codes;
  const hidden = codes.length - shown.length;
  return (
    <span className="mono" style={{ fontSize: 12, fontWeight: 500 }} title={hidden > 0 ? codes.join(" · ") : undefined}>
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

/** List table of routes for Lộ trình theo chiều and Lịch chạy tabs, linking to dedicated direction editors (A4). */
function RouteDataTab({ mode }: { mode: "stops" | "schedules" }) {
  const [query, setQuery] = useState("");
  const routes = useAdminRoutes(useDeferredValue(query));
  const rows = routes.data ?? [];
  const segment = mode === "stops" ? "stops" : "schedules";
  const label = mode === "stops" ? "lộ trình" : "lịch chạy";

  return (
    <>
      <div className={css.toolbar}>
        <SearchField label="Tìm tuyến" placeholder={`Tìm tuyến để sửa ${label}`} value={query} onChange={setQuery} />
      </div>
      <ErrorAlert error={routes.error} onRetry={() => void routes.refetch()} />
      {routes.isPending ? <Spinner /> : (
        <DataView
          caption={mode === "stops" ? "Danh sách lộ trình theo chiều" : "Danh sách lịch chạy theo chiều"}
          rows={rows}
          rowKey={(route) => route.id}
          empty={<EmptyState icon="route" title="Không có tuyến phù hợp" />}
          columns={[
            { header: "Mã tuyến", width: "110px", cell: (route) => <span className={css.code}>{route.code}</span> },
            { header: "Tên tuyến", cell: (route) => route.name },
            {
              header: "Trạm đi/về",
              cell: (route) => <span className="mono">{route.outboundStops} / {route.inboundStops}</span>,
            },
            { header: "Trạng thái", cell: (route) => <StatusBadge active={route.status === "ACTIVE"} /> },
            {
              header: "Thao tác",
              align: "right",
              cell: (route) => (
                <span className={css.actions}>
                  <Link to={`/admin/routes/${route.id}/${segment}/0`} className={css.linkButton}>Sửa lượt đi</Link>
                  <Link to={`/admin/routes/${route.id}/${segment}/1`} className={css.linkButton}>Sửa lượt về</Link>
                </span>
              ),
            },
          ]}
          card={(route) => (
            <>
              <div className="spread">
                <span className="row"><RouteBadge code={route.code} small /><strong>{route.name}</strong></span>
                <StatusBadge active={route.status === "ACTIVE"} />
              </div>
              <span className={css.actions}>
                <Link to={`/admin/routes/${route.id}/${segment}/0`} className={css.linkButton}>Sửa lượt đi</Link>
                <Link to={`/admin/routes/${route.id}/${segment}/1`} className={css.linkButton}>Sửa lượt về</Link>
              </span>
            </>
          )}
        />
      )}
    </>
  );
}
