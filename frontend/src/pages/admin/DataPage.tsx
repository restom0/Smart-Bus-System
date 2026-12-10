import { useDeferredValue, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";

import { Icon } from "../../components/Icon";
import {
  Alert, DataView, EmptyState, ErrorAlert, RouteBadge, SearchField, Spinner, StatusBadge, usePageTitle,
} from "../../components/ui";
import { useAdminRoutes, useAdminStations } from "../../lib/adminQueries";
import { dateTime } from "../../lib/format";
import type { AdminDirectionSummary, AdminRouteRow, AdminStationRow, RecordStatus } from "../../lib/types";
import css from "../console.module.css";
import { CardAction, CardFacts } from "./cards";

type Tab = "routes" | "stations" | "stops" | "schedules";
type SortDir = "asc" | "desc";

const PAGE_SIZE = 25;

const TABS: { id: Tab; label: string }[] = [
  { id: "routes", label: "Tuyến" },
  { id: "stations", label: "Trạm" },
  { id: "stops", label: "Lộ trình theo chiều" },
  { id: "schedules", label: "Lịch chạy" },
];

/** Set by the editors when they navigate back here, so the admin sees what was saved (Figma 144-24931). */
type SavedState = { saved?: string; created?: boolean; stopped?: boolean; resumed?: boolean; kind?: "route" | "station" | "stops" | "schedule" };

const OK_TEXT = "Hành khách thấy dữ liệu mới ngay khi tra cứu.";

const STOPPED_TEXT = "đã ẩn khỏi ứng dụng hành khách; dữ liệu cũ vẫn được lưu lại.";
const RESUMED_TEXT = "hiển thị lại với hành khách ngay khi tra cứu.";
const NOUNS: Record<NonNullable<SavedState["kind"]>, [string, string]> = {
  route: ["tuyến", "Tuyến"], station: ["trạm", "Trạm"], stops: ["lộ trình", "Lộ trình"], schedule: ["lịch chạy", "Lịch chạy"],
};

function SavedNotice({ saved, created, stopped, resumed, kind = "route" }: {
  saved: string; created?: boolean; stopped?: boolean; resumed?: boolean; kind?: SavedState["kind"];
}) {
  // Figma "… sau ngừng sử dụng" (144-2330, 144-3227, 144-3663, 75-892).
  if (stopped) {
    const [noun, Noun] = NOUNS[kind];
    return <Alert tone="info" title={`Đã ngừng sử dụng ${noun} ${saved}`}>{Noun} {STOPPED_TEXT}</Alert>;
  }
  if (resumed) {
    const [noun, Noun] = NOUNS[kind];
    return <Alert tone="ok" title={`Đã dùng lại ${noun} ${saved}`}>{Noun} {RESUMED_TEXT}</Alert>;
  }
  if (kind === "station") {
    return created ? (
      <Alert tone="info" title={`Đã thêm trạm ${saved}`}>
        Trạm chưa thuộc lộ trình nào. Hãy thêm trạm vào lộ trình ở tab “Lộ trình theo chiều”.
      </Alert>
    ) : <Alert tone="ok" title={`Đã lưu trạm ${saved}`}>{OK_TEXT}</Alert>;
  }
  if (kind === "stops") return <Alert tone="ok" title={`Đã lưu lộ trình ${saved}`}>{OK_TEXT}</Alert>;
  if (kind === "schedule") return <Alert tone="ok" title={`Đã lưu lịch chạy ${saved}`}>{OK_TEXT}</Alert>;
  return created ? (
    <Alert tone="info" title={`Đã thêm tuyến ${saved}`}>
      Tuyến chưa có lộ trình và lịch chạy. Hãy thêm lộ trình ở tab “Lộ trình theo chiều”, rồi thêm lịch chạy.
    </Alert>
  ) : <Alert tone="ok" title={`Đã lưu tuyến ${saved}`}>{OK_TEXT}</Alert>;
}

/** UC-04 / FR-07: routes, stations, ordered stops per direction and timetables. */
export function DataPage() {
  usePageTitle("Dữ liệu xe buýt");
  const [params, setParams] = useSearchParams();
  const savedState = useLocation().state as SavedState | null;
  const saved = savedState?.saved;
  const tab = TABS.find((item) => item.id === params.get("tab"))?.id ?? "routes";
  return (
    <>
      <div className={css.header}>
        <h1 className="page-title">Dữ liệu xe buýt</h1>
        {tab === "routes" && (
          <Link to="/admin/routes/new" className="btn btn-primary"><Icon name="plus" />Thêm tuyến</Link>
        )}
        {tab === "stations" && (
          <Link to="/admin/stations/new" className="btn btn-primary"><Icon name="plus" />Thêm trạm</Link>
        )}
        {tab === "stops" && (
          <Link to="/admin/stops/new" className="btn btn-primary"><Icon name="plus" />Thêm lộ trình</Link>
        )}
        {tab === "schedules" && (
          <Link to="/admin/schedules/new" className="btn btn-primary"><Icon name="plus" />Thêm lịch chạy</Link>
        )}
      </div>
      {saved && <SavedNotice saved={saved} created={savedState?.created} stopped={savedState?.stopped} resumed={savedState?.resumed} kind={savedState?.kind} />}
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
      <Link to={`/admin/routes/${route.id}`} className={css.linkButton}>
        {route.status === "ACTIVE" ? "Sửa" : "Xem"}
      </Link>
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
                    Tên tuyến {sortBy === "name" ? (sortDir === "asc" ? "↑" : "↓") : ""}
                  </button>
                ),
                ariaSort: ariaSort("name"),
                cell: (route) => route.name,
              },
              {
                header: "Trạm đi / về",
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
                <span className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                  <RouteBadge code={route.code} small />
                  <span className="stack" style={{ gap: 4, minWidth: 0 }}>
                    <strong>{route.name}</strong>
                    <span><StatusBadge active={route.status === "ACTIVE"} /></span>
                  </span>
                </span>
                <CardFacts facts={[["Trạm đi / về", `${route.outboundStops} / ${route.inboundStops}`], ["Cập nhật", dateTime(route.updatedAt)]]} />
                <CardAction to={`/admin/routes/${route.id}`} active={route.status === "ACTIVE"} />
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
  const [sortBy, setSortBy] = useState<"code" | "name">("code");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [page, setPage] = useState(0);
  // Figma 64-7042: the stations tab is a plain list (no search or filter); every station is paged here.
  const stations = useAdminStations("");

  const toggleSort = (field: "code" | "name") => {
    if (sortBy === field) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortBy(field);
      setSortDir("asc");
    }
    setPage(0);
  };

  const rows = useMemo(() => {
    const filtered = stations.data ?? [];
    const mult = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) =>
      sortBy === "name"
        ? a.name.localeCompare(b.name, "vi") * mult
        : a.code.localeCompare(b.code, "vi", { numeric: true }) * mult,
    );
  }, [stations.data, sortBy, sortDir]);

  const pageRows = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const ariaSort = (field: "code" | "name"): "ascending" | "descending" | "none" =>
    sortBy === field ? (sortDir === "asc" ? "ascending" : "descending") : "none";


  const actions = (station: AdminStationRow) => (
    <span className={css.actions}>
      <Link to={`/admin/stations/${station.id}`} className={css.linkButton}>
        {station.status === "ACTIVE" ? "Sửa" : "Xem"}
      </Link>
    </span>
  );

  return (
    <>
      <ErrorAlert error={stations.error} onRetry={() => void stations.refetch()} />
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
                cell: (station) => <span title={station.address ?? undefined}>{station.name}</span>,
              },
              { header: "Tuyến đi qua", cell: (station) => <RouteCodes codes={station.routeCodes} limit={6} /> },
              { header: "Trạng thái", cell: (station) => <StatusBadge active={station.status === "ACTIVE"} /> },
              { header: "Thao tác", align: "right", cell: actions },
            ]}
            card={(station) => (
              <>
                <div className="spread" style={{ alignItems: "flex-start" }}>
                  <span className="stack" style={{ gap: 2 }}>
                    <strong>{station.name}</strong>
                    <span className={`mono ${css.small}`}>{station.code}</span>
                  </span>
                  <StatusBadge active={station.status === "ACTIVE"} />
                </div>
                <CardFacts facts={[["Tuyến đi qua", <RouteCodes key="c" codes={station.routeCodes} />]]} />
                <CardAction to={`/admin/stations/${station.id}`} active={station.status === "ACTIVE"} />
              </>
            )}
          />
          <Pagination page={page} total={rows.length} onChange={setPage} />
        </>
      )}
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
interface DirectionRow {
  key: string;
  route: AdminRouteRow;
  summary: AdminDirectionSummary;
}

/** A timetable is also out of use once its direction's stop list is stopped: passengers see neither. */
function directionInUse(row: DirectionRow, mode: "stops" | "schedules") {
  if (row.route.status !== "ACTIVE" || row.summary.stopsActive === false) return false;
  return mode === "stops" || row.summary.scheduleActive !== false;
}

/** Figma "Lộ trình theo chiều" / "Lịch chạy": one row per route and direction. */
function RouteDataTab({ mode }: { mode: "stops" | "schedules" }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<RecordStatus | "">("");
  const [page, setPage] = useState(0);
  const routes = useAdminRoutes(useDeferredValue(query));
  const segment = mode === "stops" ? "stops" : "schedules";
  const rows = useMemo<DirectionRow[]>(() => (routes.data ?? [])
    .flatMap((route) => (route.directions ?? [])
      .filter((summary) => (mode === "stops" ? summary.stopCount > 0 : summary.departureCount > 0))
      .map((summary) => ({ key: `${route.id}-${summary.direction}`, route, summary })))
    .filter((row) => !status || (status === "ACTIVE") === directionInUse(row, mode)),
  [routes.data, status, mode]);
  const pageRows = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  // A row is in use only when its route is and its own stop list or timetable has not been stopped.
  const inUse = (row: DirectionRow) => directionInUse(row, mode);
  const action = (row: DirectionRow) => (
    <span className={css.actions}>
      <Link to={`/admin/routes/${row.route.id}/${segment}/${row.summary.direction}`} className={css.linkButton}>
        {inUse(row) ? "Sửa" : "Xem"}
      </Link>
    </span>
  );
  const chieu = (row: DirectionRow) => (mode === "stops"
    ? `${row.summary.label} · ${row.summary.firstStop ?? "—"} → ${row.summary.lastStop ?? "—"}`
    : `${row.summary.label} · Thứ 2 – Chủ nhật`);
  const hours = (row: DirectionRow) => `${row.summary.firstDeparture ?? "—"} – ${row.summary.lastDeparture ?? "—"}`;
  const trips = (row: DirectionRow) => `${row.summary.departureCount} chuyến`
    + (row.summary.headwayMinutes != null ? ` · ${row.summary.headwayMinutes} phút` : "");

  return (
    <>
      <div className={css.toolbar}>
        <SearchField label="Tìm tuyến" placeholder={mode === "stops" ? "Tìm theo tuyến hoặc trạm" : "Tìm theo tuyến"}
          value={query} onChange={(v) => { setQuery(v); setPage(0); }} />
        <StatusFilter value={status} onChange={(v) => { setStatus(v); setPage(0); }} />
      </div>
      <ErrorAlert error={routes.error} onRetry={() => void routes.refetch()} />
      {routes.isPending ? <Spinner /> : (
        <>
          <DataView
            caption={mode === "stops" ? "Danh sách lộ trình theo chiều" : "Danh sách lịch chạy theo chiều"}
            rows={pageRows}
            rowKey={(row) => row.key}
            empty={<EmptyState icon="route" title={mode === "stops" ? "Không có lộ trình phù hợp" : "Không có lịch chạy phù hợp"} />}
            columns={mode === "stops" ? [
              { header: "Tuyến", width: "90px", cell: (row) => <span className={css.code}>{row.route.code}</span> },
              { header: "Chiều · trạm đầu → trạm cuối", cell: chieu },
              { header: "Số trạm", cell: (row) => <span className="mono">{row.summary.stopCount}</span> },
              { header: "Trạng thái", cell: (row) => <StatusBadge active={inUse(row)} /> },
              { header: "Cập nhật", cell: (row) => <span className={`mono ${css.small}`}>{dateTime(row.route.updatedAt)}</span> },
              { header: "Thao tác", align: "right", cell: action },
            ] : [
              { header: "Tuyến", width: "90px", cell: (row) => <span className={css.code}>{row.route.code}</span> },
              { header: "Chiều · ngày áp dụng", cell: chieu },
              { header: "Giờ chạy", cell: (row) => <span className="mono">{hours(row)}</span> },
              { header: "Trạng thái", cell: (row) => <StatusBadge active={inUse(row)} /> },
              { header: "Số chuyến · giãn cách", cell: (row) => <span className={`mono ${css.small}`}>{trips(row)}</span> },
              { header: "Thao tác", align: "right", cell: action },
            ]}
            card={(row) => (
              <>
                <span className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap" }}>
                  <RouteBadge code={row.route.code} small />
                  <span className="stack" style={{ gap: 4, minWidth: 0 }}>
                    <strong>{chieu(row)}</strong>
                    <span><StatusBadge active={inUse(row)} /></span>
                  </span>
                </span>
                <CardFacts facts={mode === "stops"
                  ? [["Số trạm", row.summary.stopCount], ["Cập nhật", dateTime(row.route.updatedAt)]]
                  : [["Giờ chạy", hours(row)], ["Số chuyến · giãn cách", trips(row)]]} />
                <CardAction to={`/admin/routes/${row.route.id}/${segment}/${row.summary.direction}`}
                  active={inUse(row)} />
              </>
            )}
          />
          <Pagination page={page} total={rows.length} onChange={setPage} />
        </>
      )}
    </>
  );
}
