import { useState } from "react";
import { useSearchParams } from "react-router";

import { Alert, DataView, Dialog, ErrorAlert, Spinner, StatusChip, usePageTitle } from "../../components/ui";
import {
  useComparison,
  useCurrentTestSet,
  useEvaluationJobs,
  useEvaluationTestSets,
  useModelEvaluations,
  useModels,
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
  usePageTitle("Kết quả đánh giá");
  const [params, setParams] = useSearchParams();
  const [selectedModel, setSelectedModel] = useState<SelectedModel | null>(null);
  const current = useCurrentTestSet();
  const testSets = useEvaluationTestSets();
  const jobs = useEvaluationJobs();
  const models = useModels();
  const activeModel = models.data?.find((m) => m.active) ?? null;
  const selected = Number(params.get("testSet")) || current.data?.id || null;
  const openJobs = jobs.data?.some((job) => job.status === "QUEUED" || job.status === "RUNNING") ?? false;
  const comparison = useComparison(selected, !current.isPending && (selected !== null || Boolean(params.get("testSet"))), openJobs);
  const noCurrent = (!current.isPending && !selected && !params.get("testSet"))
    || (comparison.error instanceof ApiError && comparison.error.status === 404 && !params.get("testSet"));

  return (
    <>
      <div>
        <h1 className="page-title">Kết quả đánh giá</h1>
        <p className={css.subtitle}>Mỗi gói hợp lệ được tự động đánh giá trên bộ test hiện hành do Admin quản lý.</p>
      </div>

      <div className="grid-auto" style={{ ["--min" as string]: "240px" }}>
        <section className="card card-tight">
          <span className={css.small}>Phiên bản đang phục vụ</span>
          {models.isPending ? <Spinner /> : activeModel ? (
            <>
              <div className={css.bannerTitle}>
                {activeModel.code}
                <StatusChip variant="serving" />
              </div>
              <span className={css.small}>
                {algorithmName(activeModel.algorithm)} · {activeModel.features.length} đặc trưng
                {activeModel.trainedAt ? ` · huấn luyện ${date(activeModel.trainedAt)}` : ""} · tải lên {date(activeModel.uploadedAt)}
              </span>
              {(activeModel.hyperparameters || activeModel.fileName) && (
                <span className={`mono ${css.small}`}>
                  {activeModel.hyperparameters?.n_estimators != null ? `n_estimators=${String(activeModel.hyperparameters.n_estimators)}` : ""}
                  {activeModel.hyperparameters?.max_depth != null ? ` · max_depth=${String(activeModel.hyperparameters.max_depth)}` : ""}
                  {activeModel.fileName ? ` · ${activeModel.fileName}` : ""}
                </span>
              )}
            </>
          ) : <strong>Chưa có phiên bản đang phục vụ</strong>}
        </section>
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
        <ErrorAlert error={jobs.error} onRetry={() => void jobs.refetch()} />
        {jobs.isPending ? <Spinner /> : jobs.data?.length ? (
          <ul className={css.list}>
            {jobs.data.slice(0, 8).map((job) => {
              const total = job.totalCount ?? job.sampleCount ?? 0;
              const processed = job.processedCount ?? (job.status === "SUCCEEDED" ? total : 0);
              const pct = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : job.status === "SUCCEEDED" ? 100 : 12;
              return (
                <li key={job.id} className={css.listItem} style={{ flexDirection: "column", alignItems: "stretch", gap: 6 }}>
                  <div className="spread" style={{ gap: 10 }}>
                    <span className="row" style={{ gap: 8 }}>
                      <button type="button" className={`${css.linkButton} ${css.code}`} style={{ minWidth: 72 }}
                        onClick={() => setSelectedModel({ id: job.modelId, code: job.modelCode })}>
                        {job.modelCode}<span className="sr-only"> · xem các lần đánh giá</span>
                      </button>
                      <span className={css.small}>{algorithmName(job.algorithm)}</span>
                    </span>
                    <span className="row" style={{ gap: 8 }}>
                      {(job.status === "RUNNING" || job.status === "QUEUED") && total > 0 && (
                        <span className={`mono ${css.small}`}>{processed}/{total}</span>
                      )}
                      <span className={`badge ${JOB_STATUS[job.status].tone}`}>{JOB_STATUS[job.status].label}</span>
                    </span>
                  </div>
                  <span style={{ fontSize: 14, color: "var(--muted)" }}>{jobText(job)}</span>
                  {(job.status === "RUNNING" || job.status === "QUEUED") && (
                    <div className="progress-track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
                      aria-label={`Tiến độ đánh giá ${job.modelCode}`}>
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </li>
              );
            })}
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
                { header: "MAE (phút) ↓", cell: (row) => <span className="mono">{metric(row.mae)}</span> },
                { header: "RMSE (phút) ↓", cell: (row) => <span className="mono">{metric(row.rmse)}</span> },
                { header: "R² ↑", cell: (row) => <span className="mono">{metric(row.r2, 3)}</span> },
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
            {comparison.data.rows.length > 0 && (() => {
              const sorted = [...comparison.data.rows].sort((a, b) => a.mae - b.mae);
              const maxMae = Math.max(...sorted.map((r) => r.mae), 0.01);
              return (
                <section className="card card-tight">
                  <div className="spread">
                    <h3 className={css.cardTitle}>Biểu đồ so sánh MAE theo mô hình (phút)</h3>
                    <span className={css.small}>Thấp hơn là tốt hơn</span>
                  </div>
                  <div className="bar-chart" role="img"
                    aria-label={`Biểu đồ cột ngang MAE: ${sorted.map((r) => `${algorithmName(r.algorithm)} ${metric(r.mae)} phút`).join(", ")}`}>
                    {sorted.map((row) => (
                      <div key={row.modelId} className="bar-row">
                        <span className="bar-label" style={{ fontWeight: row.family === "RANDOM_FOREST" ? 700 : 500 }}>
                          {algorithmName(row.algorithm)} <span className={`mono ${css.small}`}>({row.modelCode})</span>
                        </span>
                        <div className="bar-track">
                          <div className={`bar-fill${row.family === "RANDOM_FOREST" ? " bar-fill-primary" : ""}`}
                            style={{ width: `${Math.max(4, (row.mae / maxMae) * 100)}%` }} />
                        </div>
                        <span className="mono" style={{ textAlign: "right", fontWeight: 600 }}>{metric(row.mae)} phút</span>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })()}
            {(() => {
              const primary = comparison.data.rows.find((r) => r.family === "RANDOM_FOREST" && r.breakdown)
                ?? comparison.data.rows.find((r) => r.breakdown);
              const breakdown = primary?.breakdown;
              if (!breakdown) return null;
              const renderBars = (items: { segment: string; mae: number }[], label: string) => {
                const maxVal = Math.max(...items.map((x) => x.mae), 0.01);
                return (
                  <div className="bar-chart" role="img" aria-label={label}>
                    {items.map((item) => (
                      <div key={item.segment} className="bar-row">
                        <span className="bar-label">{item.segment}</span>
                        <div className="bar-track">
                          <div className="bar-fill bar-fill-primary" style={{ width: `${Math.max(4, (item.mae / maxVal) * 100)}%` }} />
                        </div>
                        <span className="mono" style={{ textAlign: "right", fontWeight: 600 }}>{metric(item.mae)} phút</span>
                      </div>
                    ))}
                  </div>
                );
              };
              return (
                <div className="stack" style={{ gap: 16 }}>
                  <div className={css.columns}>
                    {breakdown.byHourBand?.length > 0 && (
                      <section className="card card-tight">
                        <h3 className={css.cardTitle}>Sai số theo khung giờ ({primary.modelCode})</h3>
                        {renderBars(breakdown.byHourBand, `Biểu đồ MAE theo khung giờ của ${primary.modelCode}`)}
                        <DataView
                          compact
                          caption={`Sai số theo khung giờ của ${primary.modelCode}`}
                          rows={breakdown.byHourBand}
                          rowKey={(b) => b.segment}
                          columns={[
                            { header: "Khung giờ", cell: (b) => b.segment },
                            { header: "Mẫu", cell: (b) => <span className="mono">{b.samples}</span>, align: "right" },
                            { header: "Thực tế TB", cell: (b) => <span className="mono">{metric(b.meanActual)}</span>, align: "right" },
                            { header: "Dự đoán TB", cell: (b) => <span className="mono">{metric(b.meanPredicted)}</span>, align: "right" },
                            { header: "MAE (phút)", cell: (b) => <span className="mono">{metric(b.mae)}</span>, align: "right" },
                            { header: "RMSE", cell: (b) => <span className="mono">{metric(b.rmse)}</span>, align: "right" },
                          ]}
                          card={(b) => (
                            <div className="spread">
                              <span>{b.segment} ({b.samples} mẫu)</span>
                              <span className="mono">MAE {metric(b.mae)} · RMSE {metric(b.rmse)}</span>
                            </div>
                          )}
                        />
                      </section>
                    )}
                    {breakdown.byRoute?.length > 0 && (
                      <section className="card card-tight">
                        <div className="spread">
                          <h3 className={css.cardTitle}>Sai số theo tuyến ({primary.modelCode})</h3>
                          {breakdown.routeEquityGap != null && (
                            <span className="badge badge-muted mono" title="Tỷ lệ MAE tuyến P90 / MAE tuyến trung vị (Ch.10 Fairness)">
                              Công bằng tuyến (P90/Med): {breakdown.routeEquityGap.toFixed(2)}×
                            </span>
                          )}
                        </div>
                        {renderBars(breakdown.byRoute.slice(0, 8), `Biểu đồ MAE theo tuyến của ${primary.modelCode}`)}
                        <DataView
                          compact
                          caption={`Sai số theo tuyến của ${primary.modelCode}`}
                          rows={breakdown.byRoute}
                          rowKey={(b) => b.segment}
                          columns={[
                            { header: "Tuyến", cell: (b) => b.segment },
                            { header: "Mẫu", cell: (b) => <span className="mono">{b.samples}</span>, align: "right" },
                            { header: "Thực tế TB", cell: (b) => <span className="mono">{metric(b.meanActual)}</span>, align: "right" },
                            { header: "Dự đoán TB", cell: (b) => <span className="mono">{metric(b.meanPredicted)}</span>, align: "right" },
                            { header: "MAE (phút)", cell: (b) => <span className="mono">{metric(b.mae)}</span>, align: "right" },
                            { header: "RMSE", cell: (b) => <span className="mono">{metric(b.rmse)}</span>, align: "right" },
                          ]}
                          card={(b) => (
                            <div className="spread">
                              <span>{b.segment} ({b.samples} mẫu)</span>
                              <span className="mono">MAE {metric(b.mae)} · RMSE {metric(b.rmse)}</span>
                            </div>
                          )}
                        />
                      </section>
                    )}
                  </div>
                  {breakdown.byHorizon?.length > 0 && (
                    <section className="card card-tight">
                      <h3 className={css.cardTitle}>Sai số theo tầm dự đoán ({primary.modelCode})</h3>
                      {renderBars(breakdown.byHorizon, `Biểu đồ MAE theo tầm dự đoán của ${primary.modelCode}`)}
                      <DataView
                        compact
                        caption={`Sai số theo tầm dự đoán của ${primary.modelCode}`}
                        rows={breakdown.byHorizon}
                        rowKey={(b) => b.segment}
                        columns={[
                          { header: "Tầm dự đoán", cell: (b) => b.segment },
                          { header: "Mẫu", cell: (b) => <span className="mono">{b.samples}</span>, align: "right" },
                          { header: "Thực tế TB", cell: (b) => <span className="mono">{metric(b.meanActual)}</span>, align: "right" },
                          { header: "Dự đoán TB", cell: (b) => <span className="mono">{metric(b.meanPredicted)}</span>, align: "right" },
                          { header: "MAE (phút)", cell: (b) => <span className="mono">{metric(b.mae)}</span>, align: "right" },
                          { header: "RMSE", cell: (b) => <span className="mono">{metric(b.rmse)}</span>, align: "right" },
                        ]}
                        card={(b) => (
                          <div className="spread">
                            <span>{b.segment} ({b.samples} mẫu)</span>
                            <span className="mono">MAE {metric(b.mae)} · RMSE {metric(b.rmse)}</span>
                          </div>
                        )}
                      />
                    </section>
                  )}
                </div>
              );
            })()}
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
            { header: "Mẫu lỗi", cell: (job) => <span className="mono">{job.failedSampleCount ?? 0}</span> },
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
