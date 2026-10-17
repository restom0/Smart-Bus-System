import { useState } from "react";
import { useSearchParams } from "react-router";

import { Alert, DataView, Dialog, ErrorAlert, Spinner } from "../../components/ui";
import {
  useComparison,
  useCurrentTestSet,
  useEvaluationJobs,
  useEvaluationTestSets,
  useModelEvaluations,
} from "../../lib/adminQueries";
import { ApiError } from "../../lib/api";
import { algorithmName } from "../../lib/catalog";
import { date, dateTime, metric } from "../../lib/format";
import { JOB_STATUS } from "../../lib/labels";
import { testSetName } from "../../lib/testSets";
import type { JobRow } from "../../lib/types";
import css from "../console.module.css";

function jobText(job: JobRow): string {
  const set = `${job.testSetCode} · v${job.testSetVersion}`;
  switch (job.status) {
    case "QUEUED":
      return `Đang chờ trong hàng đợi · ${set}`;
    case "RUNNING":
      return `Upload ${dateTime(job.createdAt)} · đang chạy trên ${set}`;
    case "FAILED":
      return job.message ?? "Đánh giá lỗi · không xếp hạng";
    case "SUCCEEDED":
      return job.trigger === "TEST_SET_CURRENT"
        ? `Tự đánh giá lại khi Admin thiết lập ${set} · ${job.sampleCount ?? 0} mẫu`
        : `Upload ${dateTime(job.createdAt)} · ${set} · ${job.sampleCount ?? 0} mẫu`;
  }
}

interface SelectedModel {
  id: number;
  code: string;
}

/** FR-12 / UC-12: automatic evaluation jobs, the RF-vs-baseline comparison on one test set version, and every run of one model. */
export function ResultsPage() {
  const [params, setParams] = useSearchParams();
  const [selectedModel, setSelectedModel] = useState<SelectedModel | null>(null);
  const current = useCurrentTestSet();
  const testSets = useEvaluationTestSets();
  const jobs = useEvaluationJobs();
  const selected = Number(params.get("testSet")) || current.data?.id || null;
  const openJobs = jobs.data?.some((job) => job.status === "QUEUED" || job.status === "RUNNING") ?? false;
  const comparison = useComparison(selected, !current.isPending, openJobs);
  const noCurrent = comparison.error instanceof ApiError && comparison.error.status === 404 && !params.get("testSet");

  return (
    <>
      <div>
        <h1 className="page-title">Kết quả đánh giá</h1>
        <p className={css.subtitle}>Mỗi gói hợp lệ được tự động đánh giá trên bộ test hiện hành do Admin quản lý.</p>
      </div>

      <div className={css.columns}>
        <section className="card card-tight">
          <span className={css.small}>Bộ test hiện hành</span>
          {current.isPending ? <Spinner /> : current.data ? (
            <>
              <div className={css.bannerTitle}>
                {testSetName(current.data)}
                <span className="badge badge-ok" style={{ fontFamily: "var(--font)" }}>Hiện hành</span>
              </div>
              <span className={css.small}>
                {current.data.rowCount.toLocaleString("vi-VN")} mẫu · Admin nhập {date(current.data.createdAt)}
              </span>
            </>
          ) : <strong>Chưa có bộ test hiện hành</strong>}
        </section>
        <section className="card card-tight">
          <label className="field" style={{ fontWeight: 400 }}>
            <span className={css.small}>Xem kết quả theo phiên bản bộ test</span>
            <select className="select" value={selected ?? ""} disabled={!testSets.data?.length}
              onChange={(event) => setParams(event.target.value ? { testSet: event.target.value } : {}, { replace: true })}>
              {!selected && <option value="">Chưa có bộ test</option>}
              {testSets.data?.map((set) => (
                <option key={set.id} value={set.id}>{testSetName(set)}{set.current ? " (hiện hành)" : ""}</option>
              ))}
            </select>
          </label>
        </section>
      </div>

      <section className="card">
        <div className="spread">
          <h2 className={css.cardTitle}>Tác vụ đánh giá tự động</h2>
          <span className={css.small}>Không cần chọn dữ liệu hoặc bấm chạy</span>
        </div>
        <ErrorAlert error={jobs.error} />
        {jobs.isPending ? <Spinner /> : jobs.data?.length ? (
          <ul className={css.list}>
            {jobs.data.slice(0, 8).map((job) => (
              <li key={job.id} className={css.listItem}>
                <button type="button" className={`${css.linkButton} ${css.code}`} style={{ minWidth: 72 }}
                  onClick={() => setSelectedModel({ id: job.modelId, code: job.modelCode })}>
                  {job.modelCode}<span className="sr-only"> · xem các lần đánh giá</span>
                </button>
                <span style={{ flex: "1 1 240px", fontSize: 14, color: "var(--muted)" }}>{jobText(job)}</span>
                <span className={`badge ${JOB_STATUS[job.status].tone}`}>{JOB_STATUS[job.status].label}</span>
              </li>
            ))}
          </ul>
        ) : <p className={css.small}>Chưa có tác vụ. Tác vụ được tạo khi nhập gói mô hình hợp lệ.</p>}
      </section>

      <section className="stack" style={{ gap: 12 }}>
        <h2 className="section-title">
          So sánh Random Forest với baseline
          {comparison.data && <span className="mono"> · {testSetName(comparison.data.testSet)}</span>}
        </h2>
        {noCurrent ? (
          <Alert tone="info" title="Chưa có bộ test hiện hành">
            Gói hợp lệ được đánh giá tự động khi Admin thiết lập bộ test hiện hành.
          </Alert>
        ) : <ErrorAlert error={comparison.error} />}
        {comparison.isPending && selected ? <Spinner /> : comparison.data && (
          <>
            {comparison.data.note && <Alert tone="warn" title={comparison.data.note} />}
            <DataView
              rows={comparison.data.rows}
              rowKey={(row) => row.modelId}
              rowClass={(row) => (row.bestMae ? "is-highlight" : undefined)}
              empty={<div className="card"><p className={css.small}>Chưa có mô hình nào được đánh giá xong trên phiên bản này.</p></div>}
              columns={[
                { header: "Mô hình", cell: (row) => <strong>{algorithmName(row.algorithm)}</strong> },
                { header: "Phiên bản", cell: (row) => <span className="mono">{row.modelCode}</span> },
                { header: "MAE (phút)", cell: (row) => <span className="mono">{metric(row.mae)}</span> },
                { header: "RMSE (phút)", cell: (row) => <span className="mono">{metric(row.rmse)}</span> },
                { header: "R²", cell: (row) => <span className="mono">{metric(row.r2, 3)}</span> },
                { header: "Số mẫu", cell: (row) => <span className="mono">{row.sampleCount}</span> },
                { header: "Kết quả", cell: (row) => (row.bestMae ? <span className="badge badge-best">MAE thấp nhất</span> : null) },
                {
                  header: <span className="sr-only">Chi tiết</span>,
                  cell: (row) => (
                    <button type="button" className="btn btn-secondary btn-sm"
                      onClick={() => setSelectedModel({ id: row.modelId, code: row.modelCode })}>
                      Các lần đánh giá
                    </button>
                  ),
                },
              ]}
              card={(row) => (
                <>
                  <div className="spread">
                    <strong>{algorithmName(row.algorithm)}</strong>
                    {row.bestMae && <span className="badge badge-best">MAE thấp nhất</span>}
                  </div>
                  <span className={css.small}>
                    <span className="mono">{row.modelCode}</span> · {row.sampleCount} mẫu
                  </span>
                  <dl className="kv" style={{ margin: 0, gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
                    <div><dt>MAE (phút)</dt><dd>{metric(row.mae)}</dd></div>
                    <div><dt>RMSE (phút)</dt><dd>{metric(row.rmse)}</dd></div>
                    <div><dt>R²</dt><dd>{metric(row.r2, 3)}</dd></div>
                  </dl>
                  <button type="button" className="btn btn-secondary btn-sm"
                    onClick={() => setSelectedModel({ id: row.modelId, code: row.modelCode })}>
                    Các lần đánh giá
                  </button>
                </>
              )}
            />
            <p className={css.small}>
              Chỉ so sánh kết quả trên cùng phiên bản bộ test; kết quả các phiên bản khác nhau không trộn.
            </p>
          </>
        )}
      </section>

      {selectedModel && <ModelRuns model={selectedModel} onClose={() => setSelectedModel(null)} />}
    </>
  );
}

const TRIGGER: Record<JobRow["trigger"], string> = {
  MODEL_UPLOADED: "Khi upload",
  TEST_SET_CURRENT: "Khi đổi bộ test hiện hành",
};

/** UC-12 step 4: every evaluation of one model with its test set version, time, samples, metrics or failure. */
function ModelRuns({ model, onClose }: { model: SelectedModel; onClose: () => void }) {
  const runs = useModelEvaluations(model.id);
  return (
    <Dialog wide title={`Các lần đánh giá · ${model.code}`}
      subtitle="Mỗi lần chạy gắn với một phiên bản bộ test; kết quả các phiên bản không trộn." onClose={onClose}>
      <ErrorAlert error={runs.error} />
      {runs.isPending ? <Spinner /> : runs.data && (
        <DataView
          rows={runs.data}
          rowKey={(job) => job.id}
          empty={<p className={css.small}>Mô hình chưa có lần đánh giá nào.</p>}
          columns={[
            { header: "Bộ test", cell: (job) => <span className="mono">{job.testSetCode} · v{job.testSetVersion}</span> },
            { header: "Tạo khi", cell: (job) => TRIGGER[job.trigger] },
            { header: "Trạng thái", cell: (job) => <span className={`badge ${JOB_STATUS[job.status].tone}`}>{JOB_STATUS[job.status].label}</span> },
            { header: "Hoàn tất", cell: (job) => <span className="mono">{dateTime(job.finishedAt)}</span> },
            { header: "Số mẫu", cell: (job) => <span className="mono">{job.sampleCount ?? "—"}</span> },
            { header: "MAE", cell: (job) => <span className="mono">{metric(job.mae)}</span> },
            { header: "RMSE", cell: (job) => <span className="mono">{metric(job.rmse)}</span> },
            { header: "R²", cell: (job) => <span className="mono">{metric(job.r2, 3)}</span> },
            { header: "Ghi chú", cell: (job) => job.message ?? "" },
          ]}
          card={(job) => (
            <>
              <div className="spread">
                <span className="mono">{job.testSetCode} · v{job.testSetVersion}</span>
                <span className={`badge ${JOB_STATUS[job.status].tone}`}>{JOB_STATUS[job.status].label}</span>
              </div>
              <span className={css.small}>
                {TRIGGER[job.trigger]} · hoàn tất {dateTime(job.finishedAt)} · {job.sampleCount ?? "—"} mẫu
              </span>
              {job.status === "SUCCEEDED" ? (
                <dl className="kv" style={{ margin: 0, gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
                  <div><dt>MAE (phút)</dt><dd>{metric(job.mae)}</dd></div>
                  <div><dt>RMSE (phút)</dt><dd>{metric(job.rmse)}</dd></div>
                  <div><dt>R²</dt><dd>{metric(job.r2, 3)}</dd></div>
                </dl>
              ) : job.message && <span className={css.small}>{job.message}</span>}
            </>
          )}
        />
      )}
      <div className={css.footerActions}>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Đóng</button>
      </div>
    </Dialog>
  );
}
