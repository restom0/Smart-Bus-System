import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { Alert, Dialog, ErrorAlert, RouteBadge, Spinner, usePageTitle } from "../../components/ui";
import { useAdminStation, useSaveStation, useSetStationStatus, useStationReferences } from "../../lib/adminQueries";
import { ApiError } from "../../lib/api";
import type { AdminStationRow } from "../../lib/types";
import css from "../console.module.css";
import editor from "./RouteDirectionEditor.module.css";
import danger from "./RouteEditorPage.module.css";

function numberOrNull(value: string): number | null {
  const parsed = Number(value.trim().replace(",", "."));
  return value.trim() === "" || Number.isNaN(parsed) ? null : parsed;
}

/** Figma "Thêm trạm" (88-3527) / "Sửa trạm" (64-7183): details, referencing routes, deactivate card. */
export function StationEditorPage() {
  const { stationId } = useParams();
  const id = stationId === undefined ? undefined : Number(stationId);
  const station = useAdminStation(id);
  usePageTitle(id !== undefined ? `Sửa trạm ${station.data?.name ?? ""}` : "Thêm trạm");

  if (id !== undefined && station.isPending) return <Spinner />;
  if (id !== undefined && (station.error || !station.data)) {
    return <ErrorAlert error={station.error} onRetry={() => void station.refetch()} />;
  }
  return <StationFormPage key={id ?? "new"} station={station.data ?? null} />;
}

function StationFormPage({ station }: { station: AdminStationRow | null }) {
  const navigate = useNavigate();
  const save = useSaveStation(station?.id ?? null);
  const setStatus = useSetStationStatus();
  const references = useStationReferences(station?.id ?? null);

  const [code, setCode] = useState(station?.code ?? "");
  const [name, setName] = useState(station?.name ?? "");
  // Figma has no address field; keep the stored one so passengers still see it.
  const address = station?.address ?? "";
  const [lat, setLat] = useState(station ? String(station.lat) : "");
  const [lng, setLng] = useState(station ? String(station.lng) : "");
  const [dirty, setDirty] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const issue = (field: string) => (save.error instanceof ApiError ? save.error.fieldError(field) : undefined);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      { code, name, address, lat: numberOrNull(lat), lng: numberOrNull(lng) },
      {
        onSuccess: () => {
          setDirty(false);
          navigate("/admin/data?tab=stations", { state: { saved: code.trim(), created: !station, kind: "station" } });
        },
      },
    );
  };

  const title = station ? `Sửa trạm ${station.code}` : "Thêm trạm";
  const routes = references.data?.routes ?? [];
  const field = (key: string, label: string, value: string, set: (v: string) => void, extra: {
    mono?: boolean; placeholder?: string; decimal?: boolean; maxLength?: number;
  } = {}) => (
    <label className="field">
      {label}
      <input className={`input${extra.mono ? " mono" : ""}`} value={value} maxLength={extra.maxLength}
        inputMode={extra.decimal ? "decimal" : undefined} placeholder={extra.placeholder}
        onChange={(e) => { set(e.target.value); setDirty(true); }}
        aria-invalid={Boolean(issue(key))} aria-describedby={issue(key) ? `station-${key}-err` : undefined} />
      {issue(key) && <span id={`station-${key}-err`} className="field-error">{issue(key)}</span>}
    </label>
  );

  return (
    <>
      <nav className={css.breadcrumb} aria-label="Đường dẫn">
        <Link to="/admin/data">Dữ liệu xe buýt</Link>
        <span>/</span>
        <Link to="/admin/data?tab=stations">Trạm</Link>
        <span>/</span>
        <span>{station ? "Sửa trạm" : "Thêm trạm"}</span>
      </nav>
      <h1 className="page-title">{title}</h1>

      <form className="stack" onSubmit={submit} noValidate>
        <div className={css.columns}>
          <section className="card">
            <h2 className={css.cardTitle}>Thông tin trạm</h2>
            {save.error instanceof ApiError && save.error.errors.length > 0 && (
              <Alert tone="bad" title={save.error.message}>Dữ liệu đã nhập được giữ nguyên để sửa.</Alert>
            )}
            {save.error && !(save.error instanceof ApiError && save.error.errors.length > 0) && (
              <ErrorAlert error={save.error} />
            )}
            {field("code", "Mã trạm", code, setCode, { mono: true, placeholder: "Q1 029", maxLength: 32 })}
            {field("name", "Tên trạm", name, setName)}
            <div className={editor.twoCols}>
              {field("lat", "Vĩ độ", lat, setLat, { mono: true, decimal: true, placeholder: "10.7769" })}
              {field("lng", "Kinh độ", lng, setLng, { mono: true, decimal: true, placeholder: "106.7009" })}
            </div>
            {issue("address") && <span className="field-error">{issue("address")}</span>}
          </section>

          <section className="card">
            <h2 className={css.cardTitle}>Lộ trình đang tham chiếu</h2>
            {station && references.isPending && <Spinner />}
            {routes.length > 0 && (
              <>
                <div className={editor.refHead}><span>Thứ tự</span><span>Tuyến · chiều</span></div>
                <ul className={editor.stops}>
                  {routes.map((route) => (
                    <li key={`${route.routeId}-${route.direction}-${route.seq}`} className={editor.refRow}>
                      <span className={editor.seq}>{route.seq}</span>
                      <span className={editor.refName}>{route.code} · {route.directionLabel}</span>
                    </li>
                  ))}
                </ul>
                <Alert tone="warn" title="Chỉ đọc">
                  Đổi vị trí trạm sẽ cập nhật bản đồ cho hành khách ở lần tra cứu tiếp theo. Muốn gỡ trạm khỏi lộ trình,
                  dùng “Ngừng sử dụng trạm” ở cuối trang.
                </Alert>
              </>
            )}
            {(!station || (!references.isPending && routes.length === 0)) && (
              <Alert tone="warn" title="Chưa thuộc lộ trình nào">
                {station ? "Chưa có lộ trình nào tham chiếu trạm này." : "Trạm mới chưa được lộ trình nào tham chiếu."}
                {" "}Sau khi lưu, thêm trạm vào lộ trình ở tab “Lộ trình theo chiều”.
              </Alert>
            )}
          </section>
        </div>

        <div className={css.footerActions}>
          <Link to="/admin/data?tab=stations" className="btn btn-secondary" style={{ color: "var(--ink)" }}>Hủy</Link>
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? "Đang lưu…" : "Lưu trạm"}
          </button>
        </div>
      </form>

      {station && (
        <section className={`card ${danger.danger}`}>
          <div className={danger.dangerText}>
            <h2 className={css.cardTitle} style={{ color: "var(--danger)" }}>
              {station.status === "ACTIVE" ? "Ngừng sử dụng trạm" : "Trạm đang ngừng sử dụng"}
            </h2>
            <p className={css.small}>
              {station.status === "ACTIVE"
                ? `Trạm sẽ ẩn khỏi ứng dụng hành khách và không nhận dữ liệu mới. Dữ liệu cũ vẫn được lưu${
                  routes.length ? `: ${routes.length} lộ trình đang dùng trạm này cần cập nhật sau đó.` : "."}`
                : "Trạm đang ẩn khỏi ứng dụng hành khách. Bạn có thể dùng lại trạm."}
            </p>
            <ErrorAlert error={setStatus.error} />
          </div>
          {station.status === "ACTIVE" ? (
            <button type="button" className={`btn ${danger.dangerButton}`} onClick={() => setConfirmDeactivate(true)}>
              Ngừng sử dụng trạm…
            </button>
          ) : (
            <button type="button" className="btn btn-secondary" disabled={setStatus.isPending}
              onClick={() => setStatus.mutate({ id: station.id, active: true }, { onSuccess: () => navigate("/admin/data?tab=stations", { state: { saved: station.code, kind: "station", resumed: true } }) })}>
              Dùng lại trạm
            </button>
          )}
        </section>
      )}

      {station && confirmDeactivate && (
        <Dialog danger title={`Ngừng sử dụng trạm ${station.name}?`} onClose={() => setConfirmDeactivate(false)}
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
          <p style={{ fontSize: 14 }}>
            Trạm sẽ không còn hiển thị với hành khách. Bản ghi trạm vẫn được giữ trong cơ sở dữ liệu.
          </p>
          <div className={css.footerActions}>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmDeactivate(false)}>Hủy</button>
            <button type="button" className="btn btn-danger" disabled={setStatus.isPending || references.isPending}
              onClick={() => setStatus.mutate({ id: station.id, active: false }, {
                onSuccess: () => { setConfirmDeactivate(false); navigate("/admin/data?tab=stations", { state: { saved: station.code, kind: "station", stopped: true } }); },
              })}>
              Xác nhận ngừng sử dụng
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
