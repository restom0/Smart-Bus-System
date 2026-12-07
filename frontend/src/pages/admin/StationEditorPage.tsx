import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { Alert, Dialog, ErrorAlert, RouteBadge, Spinner, usePageTitle } from "../../components/ui";
import { useAdminStation, useSaveStation, useSetStationStatus, useStationReferences } from "../../lib/adminQueries";
import { ApiError } from "../../lib/api";
import type { AdminStationRow } from "../../lib/types";
import css from "../console.module.css";

function numberOrNull(value: string): number | null {
  const parsed = Number(value.trim().replace(",", "."));
  return value.trim() === "" || Number.isNaN(parsed) ? null : parsed;
}

/** UC-04: Full-page station add/edit with danger zone deactivation and unsaved-changes guard (A4). */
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
  const [address, setAddress] = useState(station?.address ?? "");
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
          navigate("/admin/data?tab=stations");
        },
      },
    );
  };

  const title = station ? `Sửa trạm ${station.name}` : "Thêm trạm";
  const routes = references.data?.routes ?? [];

  return (
    <>
      <nav className={css.breadcrumb} aria-label="Đường dẫn">
        <Link to="/admin/data?tab=stations">Dữ liệu xe buýt</Link>
        <span>/</span>
        <span>{title}</span>
      </nav>
      <h1 className="page-title">{title}</h1>

      <form className="stack" style={{ gap: 20, maxWidth: 680 }} onSubmit={submit} noValidate>
        <section className="card">
          <h2 className={css.cardTitle}>Thông tin trạm</h2>
          {save.error instanceof ApiError && save.error.errors.length > 0 && (
            <Alert tone="bad" title={save.error.message}>Dữ liệu đã nhập được giữ nguyên để sửa.</Alert>
          )}
          {save.error && !(save.error instanceof ApiError && save.error.errors.length > 0) && (
            <ErrorAlert error={save.error} />
          )}
          <label className="field">
            Mã trạm
            <input className="input mono" value={code} onChange={(e) => { setCode(e.target.value); setDirty(true); }}
              maxLength={32} aria-invalid={Boolean(issue("code"))}
              aria-describedby={issue("code") ? "station-code-err" : undefined} placeholder="Q1 029" />
            {issue("code") && <span id="station-code-err" className="field-error">{issue("code")}</span>}
          </label>
          <label className="field">
            Tên trạm
            <input className="input" value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }}
              aria-invalid={Boolean(issue("name"))}
              aria-describedby={issue("name") ? "station-name-err" : undefined} />
            {issue("name") && <span id="station-name-err" className="field-error">{issue("name")}</span>}
          </label>
          <label className="field">
            Địa chỉ
            <input className="input" value={address} onChange={(e) => { setAddress(e.target.value); setDirty(true); }}
              aria-invalid={Boolean(issue("address"))}
              aria-describedby={issue("address") ? "station-addr-err" : undefined} />
            {issue("address") && <span id="station-addr-err" className="field-error">{issue("address")}</span>}
          </label>
          <div className="grid-auto" style={{ "--min": "180px" } as CSSProperties}>
            <label className="field">
              Vĩ độ
              <input className="input mono" inputMode="decimal" value={lat}
                onChange={(e) => { setLat(e.target.value); setDirty(true); }}
                aria-invalid={Boolean(issue("lat"))}
                aria-describedby={issue("lat") ? "station-lat-err" : undefined} placeholder="10.7769" />
              {issue("lat") && <span id="station-lat-err" className="field-error">{issue("lat")}</span>}
            </label>
            <label className="field">
              Kinh độ
              <input className="input mono" inputMode="decimal" value={lng}
                onChange={(e) => { setLng(e.target.value); setDirty(true); }}
                aria-invalid={Boolean(issue("lng"))}
                aria-describedby={issue("lng") ? "station-lng-err" : undefined} placeholder="106.7009" />
              {issue("lng") && <span id="station-lng-err" className="field-error">{issue("lng")}</span>}
            </label>
          </div>
          <div className={css.footerActions}>
            <Link to="/admin/data?tab=stations" className="btn btn-secondary" style={{ color: "var(--ink)" }}>Hủy</Link>
            <button type="submit" className="btn btn-primary" disabled={save.isPending}>
              {save.isPending ? "Đang lưu…" : "Lưu trạm"}
            </button>
          </div>
        </section>

        {station && (
          <section className="card" style={{ borderColor: "var(--danger)" }}>
            <h2 className={css.cardTitle} style={{ color: "var(--danger)" }}>Vùng nguy hiểm</h2>
            <p className={css.small}>
              {station.status === "ACTIVE"
                ? "Ngừng sử dụng trạm sẽ ẩn trạm khỏi bản đồ và tìm kiếm của hành khách nhưng vẫn giữ dữ liệu lịch sử."
                : "Trạm đang ngừng sử dụng. Bạn có thể kích hoạt lại để hiển thị trở lại cho hành khách."}
            </p>
            <ErrorAlert error={setStatus.error} />
            <div>
              {station.status === "ACTIVE" ? (
                <button type="button" className="btn btn-danger" onClick={() => setConfirmDeactivate(true)}>
                  Ngừng sử dụng trạm
                </button>
              ) : (
                <button type="button" className="btn btn-secondary" disabled={setStatus.isPending}
                  onClick={() => setStatus.mutate({ id: station.id, active: true }, { onSuccess: () => navigate("/admin/data?tab=stations") })}>
                  Dùng lại trạm
                </button>
              )}
            </div>
          </section>
        )}
      </form>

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
                onSuccess: () => { setConfirmDeactivate(false); navigate("/admin/data?tab=stations"); },
              })}>
              Xác nhận ngừng sử dụng
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
