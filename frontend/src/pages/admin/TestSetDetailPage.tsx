import { useState, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router";

import { Icon } from "../../components/Icon";
import { Alert, Checks, DataView, Dialog, ErrorAlert, InfoPopover, KeyValues, Spinner } from "../../components/ui";
import { useAdminTestSets, useMakeTestSetCurrent, useTestSetDetail } from "../../lib/adminQueries";
import { FEATURES, LABEL, algorithmName } from "../../lib/catalog";
import { dateTime, metric } from "../../lib/format";
import { JOB_STATUS } from "../../lib/labels";
import { testSetName, testSetRange, testSetState } from "../../lib/testSets";
import css from "../console.module.css";

/** UC-11 steps 3–4: inspect a version and make it current, which re-evaluates every stored model. */
export function TestSetDetailPage() {
  const { testSetId } = useParams();
  const id = Number(testSetId);
  const detail = useTestSetDetail(id);
  const all = useAdminTestSets();
  const makeCurrent = useMakeTestSetCurrent();
  const created = (useLocation().state as { created?: boolean } | null)?.created;
  const [confirming, setConfirming] = useState(false);

  if (detail.isPending) return <Spinner />;
  if (detail.error || !detail.data) return <ErrorAlert error={detail.error} />;
  const { summary, columns, preview, evaluations } = detail.data;
  const current = all.data?.find((set) => set.current && set.id !== summary.id);
  const state = testSetState(summary);
  const used = !summary.current && summary.evaluationCount > 0;
  const name = testSetName(summary);

  return (
    <>
      <Link to="/admin/test-sets" className="link-back"><Icon name="back" size={16} />Dữ liệu đánh giá</Link>
      <div className={css.header}>
        <div className="row" style={{ gap: 12 }}>
          <h1 className="page-title mono" style={{ fontSize: 26 }}>{name}</h1>
          <span className={`badge ${state.tone}`}>{state.label}</span>
        </div>
        {!summary.current && (
          // Figma 144-19991: a used version is read-only; changing its data means importing a new version.
          used ? <Link to="/admin/test-sets/new" className="btn btn-primary">Nhập phiên bản mới</Link> : (
            <button type="button" className="btn btn-primary" onClick={() => setConfirming(true)}>
              Đặt làm bộ test hiện hành
            </button>
          )
        )}
      </div>
      {created && (
        <Alert tone="ok" title={`Đã lưu ${name}`}>
          {current ? `Bộ test hiện hành vẫn là ${testSetName(current)}.` : "Chưa có bộ test hiện hành."}
        </Alert>
      )}
      {makeCurrent.isSuccess && (
        <Alert tone="ok" title={`${name} là bộ test hiện hành`}>
          Hệ thống đã tạo tác vụ đánh giá cho mọi mô hình đã lưu; kết quả cập nhật khi tác vụ hoàn tất.
        </Alert>
      )}
      {used && !makeCurrent.isSuccess && (
        <Alert tone="info">
          Phiên bản này không phải bộ test hiện hành. Kết quả của {summary.evaluationCount} lần đánh giá trên phiên bản này
          vẫn được giữ để đối chiếu.
        </Alert>
      )}
      {!summary.current && !used && !makeCurrent.isSuccess && (
        <Alert tone="info">
          {current ? `Bộ test hiện hành là ${testSetName(current)}. ` : "Chưa có bộ test hiện hành. "}
          Khi đặt {name} làm hiện hành, mọi mô hình đã lưu được đánh giá lại tự động trên phiên bản này.
        </Alert>
      )}
      <ErrorAlert error={makeCurrent.error} />

      <div className={css.stats}>
        <Stat label="Số mẫu" value={summary.rowCount.toLocaleString("vi-VN")} />
        <Stat label="Tuyến" value={summary.routeCount} />
        <Stat label="Chuyến (trip_id)" value={summary.tripCount} />
        <Stat label="Khoảng thời gian" value={<span style={{ fontSize: 15 }}>{testSetRange(summary)}</span>} />
      </div>

      <div className={css.columns}>
        <section className="card">
          <h2 className={css.cardTitle}>Kiểm tra dữ liệu</h2>
          <Checks items={[
            { label: `${summary.rowCount.toLocaleString("vi-VN")} mẫu, nhãn hữu hạn, không âm, có biến thiên`, passed: true },
            { label: `Đủ ${FEATURES.length} cột đặc trưng và cột nhãn`, passed: true },
            { label: "Không thiếu trường, không trùng bản ghi", passed: true },
            { label: "Không trùng chuyến với train và validation", passed: true },
          ]} />
        </section>
        <section className="card">
          <h2 className={css.cardTitle}>Thông tin</h2>
          <KeyValues items={[
            { label: "File nguồn", value: summary.fileName },
            { label: "Nhập bởi", value: `${summary.createdBy} · ${dateTime(summary.createdAt)}` },
            { label: "Cột nhãn", value: `${LABEL} · phút` },
            {
              label: "Cột đặc trưng",
              value: (
                <InfoPopover label={`${FEATURES.length} cột`} title="Cột đặc trưng">
                  <div className={css.tags}>{FEATURES.map((feature) => <span key={feature} className={css.tag}>{feature}</span>)}</div>
                </InfoPopover>
              ),
            },
            { label: "Nguồn dữ liệu", value: summary.source, mono: false },
          ]} />
          <p className={css.small}>
            Phiên bản đã dùng để đánh giá không sửa trực tiếp; thay đổi dữ liệu phải nhập phiên bản mới.
          </p>
        </section>
      </div>

      <section className="stack" style={{ gap: 12 }}>
        <h2 className="section-title">Tác vụ đánh giá trên phiên bản này</h2>
        <DataView
          rows={evaluations}
          rowKey={(job) => job.id}
          empty={
            <div className="card">
              <p className={css.small}>
                Chưa có tác vụ. Tác vụ được tạo tự động khi phiên bản được đặt làm hiện hành hoặc khi có gói mô hình mới.
              </p>
            </div>
          }
          columns={[
            { header: "Phiên bản mô hình", cell: (job) => <span className={css.code}>{job.modelCode}</span> },
            { header: "Thuật toán", cell: (job) => algorithmName(job.algorithm) },
            { header: "Trạng thái", cell: (job) => <span className={`badge ${JOB_STATUS[job.status].tone}`}>{JOB_STATUS[job.status].label}</span> },
            { header: "MAE (phút)", cell: (job) => <span className="mono">{metric(job.mae)}</span> },
            { header: "RMSE (phút)", cell: (job) => <span className="mono">{metric(job.rmse)}</span> },
            { header: "R²", cell: (job) => <span className="mono">{metric(job.r2, 3)}</span> },
            { header: "Hoàn tất", cell: (job) => <span className={`mono ${css.small}`}>{dateTime(job.finishedAt)}</span> },
          ]}
          card={(job) => (
            <>
              <div className="spread">
                <span className={css.code}>{job.modelCode}</span>
                <span className={`badge ${JOB_STATUS[job.status].tone}`}>{JOB_STATUS[job.status].label}</span>
              </div>
              <span className={css.small}>
                {algorithmName(job.algorithm)} · MAE <span className="mono">{metric(job.mae)}</span>
                {" · "}RMSE <span className="mono">{metric(job.rmse)}</span> · R² <span className="mono">{metric(job.r2, 3)}</span>
              </span>
              {job.message && <span className={css.small}>{job.message}</span>}
            </>
          )}
        />
      </section>

      {preview.length > 0 && (
        <section className="card">
          <h2 className={css.cardTitle}>{preview.length} mẫu đầu</h2>
          <div className={css.scroll}>
            <table className={css.preview}>
              <thead>
                <tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr>
              </thead>
              <tbody>
                {preview.map((row, index) => (
                  <tr key={index}>{columns.map((column) => <td key={column}>{row[column]}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {confirming && (
        <Dialog title={`Đặt ${name} làm bộ test hiện hành?`} onClose={() => setConfirming(false)}
          subtitle={current ? `Thay cho ${testSetName(current)}.` : undefined}>
          <p style={{ fontSize: 14 }}>
            Mọi mô hình đã lưu sẽ được tự động đánh giá trên phiên bản này. Kết quả trên các phiên bản trước vẫn được giữ
            để xem lại; gói mô hình mới sẽ được đánh giá trên {name}.
          </p>
          <div className={css.footerActions}>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirming(false)}>Hủy</button>
            <button type="button" className="btn btn-primary" disabled={makeCurrent.isPending}
              onClick={() => makeCurrent.mutate(summary.id, { onSettled: () => setConfirming(false) })}>
              Đặt làm hiện hành
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className={css.stat} style={{ background: "var(--surface)", border: "1px solid var(--line-soft)" }}>
      <span className={css.statLabel}>{label}</span>
      <span className={css.statValue}>{value}</span>
    </div>
  );
}
