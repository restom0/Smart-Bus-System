import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { Alert, Dialog, ErrorAlert, RouteBadge, Spinner, usePageTitle } from "../../components/ui";
import { useAdminRoute, useSaveRoute, useSetRouteStatus } from "../../lib/adminQueries";
import { ApiError } from "../../lib/api";
import type { AdminRouteDetail, AdminStop } from "../../lib/types";
import css from "../console.module.css";
import styles from "./RouteEditorPage.module.css";

/** UC-04 / FR-07: add or edit a route (Figma "Thêm tuyến", "Sửa tuyến"); stops and schedules have their own pages. */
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
    operatingStart: initial?.operatingStart ?? "",
    operatingEnd: initial?.operatingEnd ?? "",
  });

  const issues = save.error instanceof ApiError ? save.error.errors : [];
  const fieldIssue = (field: string) => issues.find((issue) => issue.field === field)?.message;

  const setField = (key: keyof typeof fields) => (event: ChangeEvent<HTMLInputElement>) => {
    setDirty(true);
    setFields({ ...fields, [key]: event.target.value });
  };

  /** Saves the route fields; stops, schedules and the fields Figma does not show are sent back unchanged. */
  const persist = (after: (id: number) => void) => {
    const refs = (list: AdminStop[]) => list.map((stop) => ({ seq: stop.seq, stationId: stop.stationId }));
    save.mutate(
      {
        code: fields.code,
        name: fields.name,
        routeType: initial?.routeType ?? "",
        operatorName: initial?.operatorName ?? "",
        ticketPrice: initial?.ticketPrice ?? null,
        operatingStart: fields.operatingStart,
        operatingEnd: fields.operatingEnd,
        outbound: refs(initial?.outbound ?? []),
        inbound: refs(initial?.inbound ?? []),
        outboundDepartures: initial?.outboundDepartures ?? [],
        inboundDepartures: initial?.inboundDepartures ?? [],
      },
      { onSuccess: (saved) => { setDirty(false); after(saved?.id ?? routeId ?? 0); } },
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    persist(() => navigate("/admin/data", { state: { saved: fields.code.trim(), created: !initial } }));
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
  const directionCount = initial ? [initial.outbound, initial.inbound].filter((list) => list.length > 0).length : 0;
  const scheduleCount = initial ? [initial.outboundDepartures, initial.inboundDepartures].filter((list) => list.length > 0).length : 0;
  const stopsPerDirection = initial ? Math.max(initial.outbound.length, initial.inbound.length) : 0;
  const references = initial ? [
    ...(initial.outbound.length > 0 ? ["Lộ trình · Lượt đi"] : []),
    ...(initial.inbound.length > 0 ? ["Lộ trình · Lượt về"] : []),
    ...(scheduleCount > 0 ? [`Lịch chạy · ${scheduleCount} lịch`] : []),
  ] : [];

  return (
    <>
      <nav className={css.breadcrumb} aria-label="Đường dẫn">
        <Link to="/admin/data">Dữ liệu xe buýt</Link>
        <span>/</span>
        <Link to="/admin/data">Tuyến</Link>
        <span>/</span>
        <span>{initial ? "Sửa tuyến" : "Thêm tuyến"}</span>
      </nav>
      <h1 className="page-title">{title}</h1>
      {issues.length > 0 ? (
        <Alert tone="bad" title={`Chưa lưu: ${issues.length} điều kiện không đạt`}>
          Dữ liệu đã nhập được giữ nguyên để sửa.
        </Alert>
      ) : <ErrorAlert error={save.error} />}

      <form className="stack" style={{ gap: 16 }} onSubmit={submit} noValidate>
        <div className={css.columns}>
          <section className="card">
            <h2 className={css.cardTitle}>Thông tin tuyến</h2>
            {input("code", "Mã tuyến", { mono: true, placeholder: "01" })}
            {input("name", "Tên tuyến", { placeholder: "Bến Thành – Bến xe Chợ Lớn" })}
            <div className={styles.grid2}>
              {input("operatingStart", "Giờ chạy đầu", { mono: true, placeholder: "05:00" })}
              {input("operatingEnd", "Giờ chạy cuối", { mono: true, placeholder: "20:00" })}
            </div>
          </section>

          {initial ? (
            <section className="card">
              <h2 className={css.cardTitle}>Lộ trình và lịch chạy</h2>
              <p className={css.small}>
                Tuyến {initial.code} · {directionCount} chiều · {stopsPerDirection} trạm/chiều · {scheduleCount} lịch chạy.
                <br />Lưu thông tin tuyến rồi mở lộ trình hoặc lịch chạy bên dưới.
              </p>
              <div className="stack" style={{ gap: 10, alignItems: "flex-start" }}>
                <button type="button" className="btn btn-secondary btn-sm" disabled={save.isPending}
                  onClick={() => persist((id) => navigate(`/admin/routes/${id}/schedules/0`))}>
                  Lưu và sửa lịch chạy
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={save.isPending}
                  onClick={() => persist((id) => navigate(`/admin/routes/${id}/stops/0`))}>
                  Lưu và sửa lộ trình
                </button>
              </div>
            </section>
          ) : (
            <section className="card">
              <h2 className={css.cardTitle}>Sau khi lưu tuyến</h2>
              <ol className={css.small} style={{ margin: 0, paddingLeft: 18 }}>
                <li>Thêm lộ trình lượt đi và lượt về ở tab “Lộ trình theo chiều”.</li>
                <li>Thêm lịch chạy cho từng chiều ở tab “Lịch chạy”.</li>
              </ol>
              <p className={css.small}>Tuyến chỉ hiện với hành khách khi có ít nhất một lộ trình đang hoạt động.</p>
            </section>
          )}
        </div>
        <div className={css.footerActions}>
          <Link to="/admin/data" className="btn btn-secondary" style={{ color: "var(--ink)" }}>Hủy</Link>
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? "Đang lưu…" : "Lưu tuyến"}
          </button>
        </div>
      </form>

      {initial && (
        <section className={`card ${styles.danger}`}>
          <div className={styles.dangerText}>
            <h2 className={css.cardTitle} style={{ color: "var(--danger)" }}>
              {initial.status === "ACTIVE" ? "Ngừng sử dụng tuyến" : "Tuyến đang ngừng sử dụng"}
            </h2>
            <p className={css.small}>
              {initial.status === "ACTIVE"
                ? `Tuyến sẽ ẩn khỏi ứng dụng hành khách và không nhận dữ liệu mới. Dữ liệu cũ vẫn được lưu: ${directionCount} lộ trình và ${scheduleCount} lịch chạy đang dùng tuyến này cần cập nhật sau đó.`
                : `Tuyến ${initial.code} đang ẩn khỏi ứng dụng hành khách.`}
            </p>
            <ErrorAlert error={setRouteStatus.error} />
          </div>
          {initial.status === "ACTIVE" ? (
            <button type="button" className={`btn ${styles.dangerButton}`} onClick={() => setConfirmDeactivate(true)}>
              Ngừng sử dụng tuyến…
            </button>
          ) : (
            <button type="button" className="btn btn-secondary" disabled={setRouteStatus.isPending}
              onClick={() => setRouteStatus.mutate({ id: initial.id, active: true }, { onSuccess: () => navigate("/admin/data", { state: { saved: initial.code, kind: "route", resumed: true } }) })}>
              Dùng lại tuyến
            </button>
          )}
        </section>
      )}

      {initial && confirmDeactivate && (
        <Dialog danger title={`Ngừng sử dụng tuyến ${initial.code}?`} onClose={() => setConfirmDeactivate(false)}
          subtitle={references.length > 0
            ? `Tuyến đang được ${directionCount} lộ trình và ${scheduleCount} lịch chạy tham chiếu.`
            : "Không có lộ trình hay lịch chạy nào tham chiếu tuyến này."}>
          {/* Figma "Ngừng sử dụng tuyến": the records that depend on this route. */}
          {references.length > 0 && (
            <ul className={`${css.issues} ${css.refs}`}>
              {references.map((label) => (
                <li key={label}>
                  <RouteBadge code={initial.code} small />
                  <span>{label}</span>
                </li>
              ))}
            </ul>
          )}
          <p style={{ fontSize: 14 }}>
            Tuyến sẽ không còn hiển thị với Bus user. Bản ghi tuyến vẫn được giữ trong cơ sở dữ liệu.
          </p>
          <div className={css.footerActions}>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmDeactivate(false)}>Hủy</button>
            <button type="button" className="btn btn-danger" disabled={setRouteStatus.isPending}
              onClick={() => setRouteStatus.mutate({ id: initial.id, active: false }, {
                onSuccess: () => { setConfirmDeactivate(false); navigate("/admin/data", { state: { saved: initial.code, kind: "route", stopped: true } }); },
              })}>
              Xác nhận ngừng sử dụng
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
