import { useDeferredValue, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { Icon } from "../../components/Icon";
import { Alert, Dialog, ErrorAlert, Spinner, usePageTitle } from "../../components/ui";
import { useAdminRoute, useAdminStations, useSaveRoute, useSetRouteStatus } from "../../lib/adminQueries";
import { ApiError } from "../../lib/api";
import type { AdminRouteDetail, AdminStop } from "../../lib/types";
import css from "../console.module.css";
import styles from "./RouteEditorPage.module.css";

type Dir = "outbound" | "inbound";

const DIRECTIONS: { id: Dir; label: string }[] = [
  { id: "outbound", label: "Lượt đi" },
  { id: "inbound", label: "Lượt về" },
];

interface PickedStation {
  stationId: number;
  name: string;
  active: boolean;
}

interface StopRow {
  key: number;
  seq: string;
  station: PickedStation | null;
}

const toRows = (stops: AdminStop[]): StopRow[] =>
  stops.map((stop, index) => ({
    key: index + 1,
    seq: String(stop.seq),
    station: { stationId: stop.stationId, name: stop.name, active: stop.active },
  }));

const parseSeq = (value: string): number | null => (/^\d+$/.test(value.trim()) ? Number(value.trim()) : null);

const parseTimes = (value: string): string[] => value.split(/[\s,;]+/).map((time) => time.trim()).filter(Boolean);

/** Row keys in the order the server validates them (by seq, blanks last), to place its errors on the right rows. */
const validationOrder = (rows: StopRow[]): number[] =>
  rows
    .map((row) => ({ key: row.key, seq: parseSeq(row.seq) ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => a.seq - b.seq)
    .map((row) => row.key);

/** UC-04 / FR-07: add or edit a route with its stops per direction and departure times. */
export function RouteEditorPage() {
  const { routeId } = useParams();
  const id = routeId === undefined ? undefined : Number(routeId);
  const route = useAdminRoute(id);
  if (id !== undefined && route.isPending) return <Spinner />;
  if (id !== undefined && (route.error || !route.data)) return <ErrorAlert error={route.error} />;
  return <RouteEditor key={id ?? "new"} routeId={id} initial={route.data ?? null} />;
}

function RouteEditor({ routeId, initial }: { routeId?: number; initial: AdminRouteDetail | null }) {
  usePageTitle(initial ? `Sửa tuyến ${initial.code}` : "Thêm tuyến");
  const navigate = useNavigate();
  const save = useSaveRoute(routeId);
  const setRouteStatus = useSetRouteStatus();
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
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
  const [fields, setFields] = useState({
    code: initial?.code ?? "",
    name: initial?.name ?? "",
    routeType: initial?.routeType ?? "",
    operatorName: initial?.operatorName ?? "",
    ticketPrice: initial?.ticketPrice != null ? String(initial.ticketPrice) : "",
    operatingStart: initial?.operatingStart ?? "",
    operatingEnd: initial?.operatingEnd ?? "",
  });
  const [stops, setStops] = useState<Record<Dir, StopRow[]>>({
    outbound: toRows(initial?.outbound ?? []),
    inbound: toRows(initial?.inbound ?? []),
  });
  const [departures, setDepartures] = useState<Record<Dir, string>>({
    outbound: (initial?.outboundDepartures ?? []).join(", "),
    inbound: (initial?.inboundDepartures ?? []).join(", "),
  });
  const [direction, setDirection] = useState<Dir>("outbound");
  const [submittedOrder, setSubmittedOrder] = useState<Record<Dir, number[]>>({ outbound: [], inbound: [] });
  const [localPriceError, setLocalPriceError] = useState<string | null>(null);

  const issues = save.error instanceof ApiError ? save.error.errors : [];
  const fieldIssue = (field: string) =>
    (field === "ticketPrice" && localPriceError) ? localPriceError : issues.find((issue) => issue.field === field)?.message;
  const rowIssues = (dir: Dir, key: number, part?: "seq" | "stationId") => {
    const index = submittedOrder[dir].indexOf(key);
    if (index < 0) return [];
    return issues
      .filter((issue) => (part ? [`${dir}[${index}].${part}`] : [`${dir}[${index}].seq`, `${dir}[${index}].stationId`])
        .includes(issue.field ?? ""))
      .map((issue) => issue.message);
  };
  const directionIssueCount = (dir: Dir) =>
    issues.filter((issue) => new RegExp(`^${dir}(\\[|$)|^${dir}Departures$`).test(issue.field ?? "")).length;

  const setField = (key: keyof typeof fields) => (event: ChangeEvent<HTMLInputElement>) => {
    setDirty(true);
    setFields({ ...fields, [key]: event.target.value });
  };
  const updateRows = (dir: Dir, nextRows: StopRow[]) => {
    setDirty(true);
    setStops({ ...stops, [dir]: nextRows });
  };
  const rows = stops[direction];

  const addStop = () => {
    const nextSeq = rows.reduce((max, row) => Math.max(max, parseSeq(row.seq) ?? 0), 0) + 1;
    const key = rows.reduce((max, row) => Math.max(max, row.key), 0) + 1;
    updateRows(direction, [...rows, { key, seq: String(nextSeq), station: null }]);
  };

  const renumber = () => updateRows(direction, rows.map((row, index) => ({ ...row, seq: String(index + 1) })));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmittedOrder({ outbound: validationOrder(stops.outbound), inbound: validationOrder(stops.inbound) });
    const refs = (list: StopRow[]) => list.map((row) => ({ seq: parseSeq(row.seq), stationId: row.station?.stationId ?? null }));
    const price = fields.ticketPrice.trim();
    if (price !== "" && (!/^\d+$/.test(price) || !Number.isFinite(Number(price)))) {
      setLocalPriceError("Giá vé phải là số nguyên không âm (ví dụ 7000)");
      return;
    }
    setLocalPriceError(null);
    save.mutate(
      {
        code: fields.code,
        name: fields.name,
        routeType: fields.routeType,
        operatorName: fields.operatorName,
        ticketPrice: price === "" ? null : Number(price),
        operatingStart: fields.operatingStart,
        operatingEnd: fields.operatingEnd,
        outbound: refs(stops.outbound),
        inbound: refs(stops.inbound),
        outboundDepartures: parseTimes(departures.outbound),
        inboundDepartures: parseTimes(departures.inbound),
      },
      { onSuccess: () => { setDirty(false); navigate("/admin/data", { state: { saved: fields.code.trim() } }); } },
    );
  };

  const title = initial ? `Sửa tuyến ${initial.code}` : "Thêm tuyến";
  const input = (key: keyof typeof fields, label: string, options: { mono?: boolean; placeholder?: string } = {}) => (
    <label className="field">
      {label}
      <input className={`input${options.mono ? " mono" : ""}`} value={fields[key]} onChange={setField(key)}
        placeholder={options.placeholder} aria-invalid={Boolean(fieldIssue(key))} />
      {fieldIssue(key) && <span className="field-error">{fieldIssue(key)}</span>}
    </label>
  );

  return (
    <>
      <nav className={css.breadcrumb} aria-label="Đường dẫn">
        <Link to="/admin/data">Dữ liệu xe buýt</Link>
        <span>/</span>
        <span>{title}</span>
      </nav>
      <h1 className="page-title">{title}</h1>
      {issues.length > 0 ? (
        <Alert tone="bad" title={`Chưa lưu: ${issues.length} điều kiện không đạt`}>
          Dữ liệu đã nhập được giữ nguyên để sửa.
        </Alert>
      ) : <ErrorAlert error={save.error} />}

      <form className="stack" style={{ gap: 20 }} onSubmit={submit} noValidate>
        <div className={css.columns}>
          <section className="card">
            <h2 className={css.cardTitle}>Thông tin tuyến</h2>
            {input("code", "Mã tuyến", { mono: true, placeholder: "01" })}
            {input("name", "Tên tuyến", { placeholder: "Bến Thành – Bến xe Chợ Lớn" })}
            <div className={styles.grid2}>
              {input("operatingStart", "Giờ chạy đầu", { mono: true, placeholder: "05:00" })}
              {input("operatingEnd", "Giờ chạy cuối", { mono: true, placeholder: "20:00" })}
            </div>
            <div className={styles.grid2}>
              {input("routeType", "Loại tuyến", { placeholder: "Phổ thông - Có trợ giá" })}
              {input("ticketPrice", "Giá vé (đồng)", { mono: true, placeholder: "7000" })}
            </div>
            {input("operatorName", "Đơn vị vận hành")}
          </section>

          <section className="card">
            <div className="spread">
              <h2 className={css.cardTitle}>Lộ trình theo chiều</h2>
              <div className={styles.toggle} role="tablist" aria-label="Chiều">
                {DIRECTIONS.map((item) => {
                  const count = directionIssueCount(item.id);
                  return (
                    <button key={item.id} type="button" role="tab" aria-selected={item.id === direction}
                      className={`${styles.toggleButton} ${item.id === direction ? styles.toggleActive : ""}`}
                      onClick={() => setDirection(item.id)}>
                      {item.label}
                      {count > 0 && <span className={styles.errorDot} aria-label={`${count} lỗi`}>{count}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
            {fieldIssue(direction) && <span className="field-error">{fieldIssue(direction)}</span>}
            {rows.length > 0 ? (
              <>
                <div className={styles.stopHead} aria-hidden="true"><span>Thứ tự</span><span>Trạm</span><span /></div>
                {rows.map((row, index) => (
                  <div key={row.key} className={styles.stopItem}>
                    <div className={styles.stopRow}>
                      <input className={`input ${styles.seq}`} inputMode="numeric" value={row.seq}
                        aria-label={`Thứ tự trạm ở dòng ${index + 1}`}
                        aria-invalid={rowIssues(direction, row.key, "seq").length > 0}
                        onChange={(event) => updateRows(direction,
                          rows.map((item) => (item.key === row.key ? { ...item, seq: event.target.value } : item)))} />
                      <StationPicker label={`Trạm ở dòng ${index + 1}`} value={row.station}
                        invalid={rowIssues(direction, row.key, "stationId").length > 0}
                        onChange={(station) => updateRows(direction,
                          rows.map((item) => (item.key === row.key ? { ...item, station } : item)))} />
                      <button type="button" className={styles.remove} aria-label={`Xóa trạm ở dòng ${index + 1}`}
                        onClick={() => updateRows(direction, rows.filter((item) => item.key !== row.key))}>
                        <Icon name="cross" size={16} />
                      </button>
                    </div>
                    {rowIssues(direction, row.key).map((message) => (
                      <span key={message} className="field-error">{message}</span>
                    ))}
                  </div>
                ))}
              </>
            ) : <span className={css.small}>Chưa có trạm ở chiều này.</span>}
            <div className="row">
              <button type="button" className={`btn btn-sm ${styles.addStop}`} onClick={addStop}>
                <Icon name="plus" size={16} />Thêm trạm
              </button>
              {rows.length > 1 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={renumber}>
                  Đánh số lại 1–{rows.length}
                </button>
              )}
            </div>
            <label className="field">
              Giờ xuất bến · {DIRECTIONS.find((item) => item.id === direction)?.label}
              <textarea className="textarea mono" rows={3} value={departures[direction]} placeholder="05:00, 05:15, 05:30"
                aria-invalid={Boolean(fieldIssue(`${direction}Departures`))}
                onChange={(event) => setDepartures({ ...departures, [direction]: event.target.value })} />
              <span className={css.small} style={{ fontWeight: 400 }}>Giờ dạng HH:mm, cách nhau bởi dấu phẩy.</span>
              {fieldIssue(`${direction}Departures`) && (
                <span className="field-error">{fieldIssue(`${direction}Departures`)}</span>
              )}
            </label>
          </section>
        </div>
        <div className={css.footerActions}>
          <Link to="/admin/data" className="btn btn-secondary" style={{ color: "var(--ink)" }}>Hủy</Link>
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? "Đang lưu…" : "Lưu tuyến"}
          </button>
        </div>
      </form>

      {initial && (
        <section className="card" style={{ borderColor: "var(--danger)" }}>
          <h2 className={css.cardTitle} style={{ color: "var(--danger)" }}>Vùng nguy hiểm</h2>
          <p className={css.small}>
            {initial.status === "ACTIVE"
              ? `Tuyến ${initial.code} đang có ${initial.outbound.length} trạm lượt đi, ${initial.inbound.length} trạm lượt về và ${initial.outboundDepartures.length + initial.inboundDepartures.length} khung giờ xuất bến.`
              : `Tuyến ${initial.code} hiện đang ngừng sử dụng.`}
          </p>
          <ErrorAlert error={setRouteStatus.error} />
          <div>
            {initial.status === "ACTIVE" ? (
              <button type="button" className="btn btn-danger" onClick={() => setConfirmDeactivate(true)}>
                Ngừng sử dụng tuyến
              </button>
            ) : (
              <button type="button" className="btn btn-secondary" disabled={setRouteStatus.isPending}
                onClick={() => setRouteStatus.mutate({ id: initial.id, active: true }, { onSuccess: () => navigate("/admin/data") })}>
                Dùng lại tuyến
              </button>
            )}
          </div>
        </section>
      )}

      {initial && confirmDeactivate && (
        <Dialog danger title={`Ngừng sử dụng tuyến ${initial.code}?`} subtitle={initial.name}
          onClose={() => setConfirmDeactivate(false)}>
          <p style={{ fontSize: 14 }}>
            Tuyến sẽ không còn hiển thị với hành khách ({initial.outbound.length} trạm lượt đi, {initial.inbound.length} trạm lượt về, {initial.outboundDepartures.length + initial.inboundDepartures.length} khung giờ). Bản ghi vẫn được giữ trong cơ sở dữ liệu.
          </p>
          <div className={css.footerActions}>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmDeactivate(false)}>Hủy</button>
            <button type="button" className="btn btn-danger" disabled={setRouteStatus.isPending}
              onClick={() => setRouteStatus.mutate({ id: initial.id, active: false }, {
                onSuccess: () => { setConfirmDeactivate(false); navigate("/admin/data"); },
              })}>
              Xác nhận ngừng sử dụng
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** Station search inside a stop row; inactive stations stay visible so the error can be explained (FR-07). */
function StationPicker({ label, value, invalid, onChange }: {
  label: string;
  value: PickedStation | null;
  invalid: boolean;
  onChange: (station: PickedStation) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const stations = useAdminStations(useDeferredValue(query), open);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  if (!open) {
    return (
      <button type="button" className={styles.pickerButton} aria-invalid={invalid}
        aria-label={`${label}: ${value?.name ?? "chưa chọn"}`} onClick={() => setOpen(true)}>
        <span className={`${styles.pickerName} ${value ? "" : styles.placeholder}`}>{value?.name ?? "Chọn trạm"}</span>
        {value && !value.active && <span className="badge badge-muted">Ngừng sử dụng</span>}
      </button>
    );
  }

  return (
    <div ref={ref} className={styles.picker}>
      <input className="input" autoFocus value={query} placeholder="Tìm tên hoặc mã trạm" aria-label={label}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => event.key === "Escape" && setOpen(false)} />
      <ul className={styles.options}>
        {stations.error ? (
          <li style={{ padding: 8 }}><ErrorAlert error={stations.error} onRetry={() => void stations.refetch()} /></li>
        ) : null}
        {stations.isPending && <li className={styles.optionMeta} style={{ padding: 8 }}>Đang tìm…</li>}
        {stations.data?.length === 0 && <li className={styles.optionMeta} style={{ padding: 8 }}>Không tìm thấy trạm</li>}
        {stations.data?.slice(0, 30).map((station) => (
          <li key={station.id}>
            <button type="button" className={styles.option} onClick={() => {
              onChange({ stationId: station.id, name: station.name, active: station.status === "ACTIVE" });
              setOpen(false);
              setQuery("");
            }}>
              <span>
                {station.name}
                {station.status === "INACTIVE" && <span className="badge badge-muted" style={{ marginLeft: 8 }}>Ngừng sử dụng</span>}
              </span>
              <span className={styles.optionMeta}>{station.code}{station.address ? ` · ${station.address}` : ""}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
