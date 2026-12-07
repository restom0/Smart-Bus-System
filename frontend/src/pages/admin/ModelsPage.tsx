import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Icon } from "../../components/Icon";
import { Alert, DataView, Dialog, EmptyState, ErrorAlert, KeyValues, Spinner, StatusChip, usePageTitle } from "../../components/ui";
import {
  useActivateModel, useActivations, useCurrentTestSet, useModelDetail, useModels, useRollbackModel,
} from "../../lib/adminQueries";
import { algorithmName } from "../../lib/catalog";
import { bytes, dateTime, metric } from "../../lib/format";
import { JOB_STATUS, modelState } from "../../lib/labels";
import { testSetName } from "../../lib/testSets";
import type { EvaluationSnapshot, ModelSummary, TestSetSummary } from "../../lib/types";
import css from "../console.module.css";

/** UC-09 / FR-10: activate an evaluated Random Forest, roll back, and keep the activation history. */
export function ModelsPage() {
  usePageTitle("Phiên bản mô hình");
  const client = useQueryClient();
  const models = useModels();
  const activations = useActivations();
  const currentTestSet = useCurrentTestSet();
  const activate = useActivateModel();
  const rollback = useRollbackModel();
  const [candidateId, setCandidateId] = useState<number | null>(null);
  const [detailModel, setDetailModel] = useState<ModelSummary | null>(null);
  const [rollingBack, setRollingBack] = useState(false);
  const [reason, setReason] = useState("");
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareA, setCompareA] = useState<number | "">("");
  const [compareB, setCompareB] = useState<number | "">("");

  const active = models.data?.find((model) => model.active);
  const latest = activations.data?.[0];
  const evaluated = (models.data ?? []).filter((m) => m.status === "EVALUATED" && m.evaluation);
  // Best evaluated Random Forest candidate (lowest MAE) gets the single primary CTA (Figma P1-3).
  const bestRfId = evaluated
    .filter((m) => m.family === "RANDOM_FOREST" && m.evaluation?.mae != null)
    .sort((a, b) => (a.evaluation!.mae! - b.evaluation!.mae!))[0]?.id ?? null;
  const bestMaeId = evaluated.filter((m) => m.evaluation?.mae != null).sort((a, b) => a.evaluation!.mae! - b.evaluation!.mae!)[0]?.id ?? null;
  const bestRmseId = evaluated.filter((m) => m.evaluation?.rmse != null).sort((a, b) => a.evaluation!.rmse! - b.evaluation!.rmse!)[0]?.id ?? null;
  const bestR2Id = evaluated.filter((m) => m.evaluation?.r2 != null).sort((a, b) => b.evaluation!.r2! - a.evaluation!.r2!)[0]?.id ?? null;

  const deltaNode = (model: ModelSummary, pick: (e: EvaluationSnapshot) => number | null, lowerIsBetter: boolean, digits = 2) => {
    if (!active || model.id === active.id || !active.evaluation || !model.evaluation) return null;
    if (active.evaluation.testSetId !== model.evaluation.testSetId) return null;
    const base = pick(active.evaluation);
    const val = pick(model.evaluation);
    if (base == null || val == null) return null;
    const diff = val - base;
    if (Math.abs(diff) < 1e-4) return null;
    const better = lowerIsBetter ? diff < 0 : diff > 0;
    const sign = diff > 0 ? "+" : "−";
    const arrow = diff > 0 ? "▲" : "▼";
    return (
      <span className={better ? "delta-good" : "delta-bad"} style={{ marginLeft: 6 }} aria-label={`${better ? "tốt hơn" : "kém hơn"} ${Math.abs(diff).toFixed(digits)}`}>
        {arrow}{sign}{Math.abs(diff).toFixed(digits)}
      </span>
    );
  };
  // The active model and the history come from two requests and another Admin may act between them; only a pair
  // that agrees can name the version a rollback restores. Both are sent back so the API refuses a changed history.
  const inSync = models.data !== undefined && activations.data !== undefined
    && (active ? latest?.newCode === active.code : latest === undefined);
  const previousCode = inSync ? latest?.previousCode ?? null : null;
  const expectedActivationId = inSync ? latest?.id ?? 0 : undefined;
  const candidate = models.data?.find((model) => model.id === candidateId) ?? null;
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["models"] });
    void client.invalidateQueries({ queryKey: ["evaluation", "current"] });
  };

  const action = (model: ModelSummary) => {
    if (model.active) return <span className={css.small}>Đang phục vụ</span>;
    const canActivateFamily = model.activatable !== undefined
      ? (model.activatable || model.status !== "EVALUATED")
      : model.family === "RANDOM_FOREST";
    if (!canActivateFamily && model.family !== "RANDOM_FOREST") {
      return <span className={css.small}>Chỉ kích hoạt Random Forest</span>;
    }
    if (model.status === "PENDING_EVALUATION") {
      return <span className={css.small}>{model.statusReason ? "Chờ bộ test hiện hành" : "Đang tự động đánh giá"}</span>;
    }
    if (model.status === "EVALUATION_FAILED") return <span className={css.small}>Không kích hoạt được</span>;
    if (model.activatable === false) return <span className={css.small}>Chưa đủ điều kiện kích hoạt</span>;
    const isRecommended = model.id === bestRfId;
    return (
      <button type="button" className={`btn ${isRecommended ? "btn-primary" : "btn-secondary"} btn-sm`} onClick={() => {
        activate.reset();
        setCandidateId(model.id);
        refresh();
      }}>
        Kích hoạt
      </button>
    );
  };

  return (
    <>
      <div className={css.header}>
        <h1 className="page-title">Phiên bản mô hình</h1>
        {(models.data?.length ?? 0) >= 2 && (
          <button type="button" className="btn btn-secondary" onClick={() => {
            const list = models.data ?? [];
            setCompareA(active?.id ?? list[0]?.id ?? "");
            setCompareB(list.find((m) => m.id !== (active?.id ?? list[0]?.id))?.id ?? "");
            setCompareOpen(true);
          }}>
            So sánh 2 phiên bản
          </button>
        )}
      </div>
      {successMsg && <Alert tone="ok" title={successMsg} />}
      <ErrorAlert error={models.error ?? activations.error} onRetry={refresh} />
      {active ? (
        <div className={`${css.banner} ${css.bannerNeutral}`}>
          <span className={css.bannerIcon}><Icon name="layers" size={22} /></span>
          <div className={css.grow}>
            <div className={css.bannerTitle}>
              {active.code}
              <span className="badge badge-ok" style={{ fontFamily: "var(--font)" }}>Đang kích hoạt</span>
            </div>
            <span className={css.small}>
              {algorithmName(active.algorithm)}{inSync && latest ? ` · kích hoạt ${dateTime(latest.performedAt)}` : ""}
            </span>
          </div>
          {previousCode && (
            <button type="button" className="btn btn-secondary" onClick={() => {
              rollback.reset();
              setRollingBack(true);
              refresh();
            }}>
              <Icon name="history" />Khôi phục phiên bản trước ({previousCode})
            </button>
          )}
        </div>
      ) : models.data && (
        <div className={`${css.banner} ${css.bannerNeutral}`}>
          <span className={css.bannerIcon} style={{ background: "var(--warning-soft)", color: "var(--warning)" }}>
            <Icon name="warning" size={22} />
          </span>
          <div className={css.grow}>
            <strong>Chưa có phiên bản được kích hoạt</strong>
            <p className={css.small}>Bus user thấy thông báo “Dự đoán tạm thời không khả dụng” cho tới khi kích hoạt một Random Forest đã đánh giá.</p>
          </div>
        </div>
      )}

      {models.isPending ? <Spinner /> : (
        <DataView
          rows={models.data ?? []}
          rowKey={(model) => model.id}
          rowClass={(model) => (model.active ? "is-selected" : undefined)}
          empty={<EmptyState icon="layers" title="Chưa có phiên bản mô hình">Data Scientist nhập gói mô hình ở trang Nhập mô hình.</EmptyState>}
          columns={[
            {
              header: "Phiên bản",
              cell: (model) => (
                <span className="row" style={{ gap: 6 }}>
                  <button type="button" className={`${css.linkButton} ${css.code}`} onClick={() => setDetailModel(model)}>
                    {model.code}
                  </button>
                  {model.id === bestRfId && !model.active && <span className="badge badge-best">Tốt nhất</span>}
                </span>
              ),
            },
            { header: "Thuật toán", cell: (model) => algorithmName(model.algorithm) },
            { header: "Trạng thái", cell: (model) => <span className={`badge ${modelState(model).tone}`}>{modelState(model).label}</span> },
            {
              header: "MAE (phút) ↓",
              cell: (model) => (
                <span className="row" style={{ gap: 4 }}>
                  <span className="mono">{metric(model.evaluation?.mae)}{deltaNode(model, (e) => e.mae, true, 2)}</span>
                  {model.id === bestMaeId && <StatusChip variant="best" />}
                </span>
              ),
            },
            {
              header: "RMSE (phút) ↓",
              cell: (model) => (
                <span className="row" style={{ gap: 4 }}>
                  <span className="mono">{metric(model.evaluation?.rmse)}{deltaNode(model, (e) => e.rmse, true, 2)}</span>
                  {model.id === bestRmseId && <StatusChip variant="best" />}
                </span>
              ),
            },
            {
              header: "R² ↑",
              cell: (model) => (
                <span className="row" style={{ gap: 4 }}>
                  <span className="mono">{metric(model.evaluation?.r2, 3)}{deltaNode(model, (e) => e.r2, false, 3)}</span>
                  {model.id === bestR2Id && <StatusChip variant="best" />}
                </span>
              ),
            },
            {
              header: "Bộ test",
              cell: (model) => <span className={`mono ${css.small}`}>{model.evaluation ? testSetName({ code: model.evaluation.testSetCode, version: model.evaluation.testSetVersion }) : "—"}</span>,
            },
            { header: "Thao tác", align: "right", cell: action },
          ]}
          card={(model) => (
            <>
              <div className="spread">
                <span className={css.code}>{model.code}</span>
                <span className={`badge ${modelState(model).tone}`}>{modelState(model).label}</span>
              </div>
              <span className={css.small}>
                {algorithmName(model.algorithm)} · MAE <span className="mono">{metric(model.evaluation?.mae)}</span>
                {" · "}RMSE <span className="mono">{metric(model.evaluation?.rmse)}</span>
                {" · "}R² <span className="mono">{metric(model.evaluation?.r2, 3)}</span>
              </span>
              <div>{action(model)}</div>
            </>
          )}
        />
      )}

      <section className="card">
        <h2 className={css.cardTitle}>Lịch sử kích hoạt</h2>
        {activations.data?.length ? (
          <ol className={css.list}>
            {activations.data.map((row) => (
              <li key={row.id} className={css.listItem}>
                <span className={`mono ${css.small}`} style={{ minWidth: 150 }}>{dateTime(row.performedAt)}</span>
                <span className={css.code}>{row.previousCode ?? "—"} → {row.newCode}</span>
                <span className={css.small}>
                  {row.performedBy} · {row.action === "ROLLBACK" ? "khôi phục" : row.previousCode ? "kích hoạt" : "kích hoạt lần đầu"}
                  {row.reason ? ` · Lý do: ${row.reason}` : ""}
                </span>
              </li>
            ))}
          </ol>
        ) : <p className={css.small}>Chưa có lần kích hoạt nào.</p>}
      </section>

      {candidate && (
        <Dialog wide title={`Kích hoạt ${candidate.code}?`} onClose={() => { setCandidateId(null); setReason(""); }}
          subtitle={`Mọi yêu cầu dự đoán sau thời điểm chuyển sẽ dùng ${candidate.code}.`}>
          <Comparison active={active ?? null} candidate={candidate} currentTestSet={currentTestSet.data ?? null} />
          <label className="field">
            Lý do kích hoạt (tùy chọn)
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: MAE giảm 0.35 phút trên bộ test hiện hành" maxLength={300} />
          </label>
          <p className={css.small}>
            Hệ thống chạy thử {candidate.code} trên mẫu đầu vào chuẩn trước khi chuyển; nếu lỗi,
            {active ? ` ${active.code}` : " hệ thống"} tiếp tục phục vụ như cũ.
          </p>
          <ErrorAlert error={activate.error} onRetry={() => activate.mutate(
            { modelId: candidate.id, expectedActivationId, reason },
            { onSuccess: () => { setSuccessMsg(`Đã kích hoạt phiên bản ${candidate.code}`); setCandidateId(null); setReason(""); } },
          )} />
          <div className={css.footerActions}>
            <button type="button" className="btn btn-secondary" onClick={() => { setCandidateId(null); setReason(""); }}>Hủy</button>
            <button type="button" className="btn btn-primary" disabled={activate.isPending || !inSync}
              onClick={() => activate.mutate(
                { modelId: candidate.id, expectedActivationId, reason },
                { onSuccess: () => { setSuccessMsg(`Đã kích hoạt phiên bản ${candidate.code}`); setCandidateId(null); setReason(""); } },
              )}>
              {activate.isPending ? "Đang kích hoạt…" : `Kích hoạt ${candidate.code}`}
            </button>
          </div>
        </Dialog>
      )}

      {detailModel && <ModelDetailDialog model={detailModel} onClose={() => setDetailModel(null)} />}

      {compareOpen && models.data && (
        <Dialog wide title="So sánh 2 phiên bản mô hình" onClose={() => setCompareOpen(false)}>
          <div className="grid-auto" style={{ gap: 12 }}>
            <label className="field">
              Phiên bản A
              <select className="select" value={compareA} onChange={(e) => setCompareA(Number(e.target.value))}>
                {models.data.map((m) => <option key={m.id} value={m.id}>{m.code} ({algorithmName(m.algorithm)})</option>)}
              </select>
            </label>
            <label className="field">
              Phiên bản B
              <select className="select" value={compareB} onChange={(e) => setCompareB(Number(e.target.value))}>
                {models.data.map((m) => <option key={m.id} value={m.id}>{m.code} ({algorithmName(m.algorithm)})</option>)}
              </select>
            </label>
          </div>
          {(() => {
            const mA = models.data.find((m) => m.id === compareA) ?? null;
            const mB = models.data.find((m) => m.id === compareB) ?? null;
            if (!mA || !mB) return null;
            return (
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Chỉ số</th>
                    <th scope="col">{mA.code}</th>
                    <th scope="col">{mB.code}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr><td>Thuật toán</td><td>{algorithmName(mA.algorithm)}</td><td>{algorithmName(mB.algorithm)}</td></tr>
                  <tr><td>Phiên bản dữ liệu</td><td className="mono">{mA.dataVersion}</td><td className="mono">{mB.dataVersion}</td></tr>
                  <tr><td>MAE (phút) ↓</td><td className="mono">{metric(mA.evaluation?.mae)}</td><td className="mono">{metric(mB.evaluation?.mae)}</td></tr>
                  <tr><td>RMSE (phút) ↓</td><td className="mono">{metric(mA.evaluation?.rmse)}</td><td className="mono">{metric(mB.evaluation?.rmse)}</td></tr>
                  <tr><td>R² ↑</td><td className="mono">{metric(mA.evaluation?.r2, 3)}</td><td className="mono">{metric(mB.evaluation?.r2, 3)}</td></tr>
                </tbody>
              </table>
            );
          })()}
          <div className={css.footerActions}>
            <button type="button" className="btn btn-secondary" onClick={() => setCompareOpen(false)}>Đóng</button>
          </div>
        </Dialog>
      )}

      {rollingBack && (
        <Dialog danger title={previousCode ? `Khôi phục ${previousCode}?` : "Khôi phục phiên bản trước"}
          onClose={() => { setRollingBack(false); setReason(""); }}
          subtitle={active && previousCode ? `${active.code} ngừng phục vụ nhưng vẫn được lưu.` : undefined}>
          <p style={{ fontSize: 14 }}>
            {previousCode
              ? `${previousCode} sẽ phục vụ mọi yêu cầu dự đoán sau thời điểm chuyển. Lần khôi phục được ghi vào lịch sử kích hoạt.`
              : models.isFetching || activations.isFetching
                ? "Đang tải lại lịch sử kích hoạt…"
                : "Không còn phiên bản trước để khôi phục."}
          </p>
          <label className="field">
            Lý do khôi phục (tùy chọn)
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="Ví dụ: Phát hiện sai số tăng bất thường trên tuyến 01" maxLength={300} />
          </label>
          <ErrorAlert error={rollback.error} onRetry={() => rollback.mutate(
            { expectedActivationId, reason },
            { onSuccess: () => { setSuccessMsg(`Đã khôi phục phiên bản ${previousCode ?? ""}`); setRollingBack(false); setReason(""); } },
          )} />
          <div className={css.footerActions}>
            <button type="button" className="btn btn-secondary" onClick={() => { setRollingBack(false); setReason(""); }}>Hủy</button>
            <button type="button" className="btn btn-primary" disabled={rollback.isPending || !previousCode}
              onClick={() => rollback.mutate(
                { expectedActivationId, reason },
                { onSuccess: () => { setSuccessMsg(`Đã khôi phục phiên bản ${previousCode ?? ""}`); setRollingBack(false); setReason(""); } },
              )}>
              {rollback.isPending ? "Đang khôi phục…" : previousCode ? `Khôi phục ${previousCode}` : "Khôi phục"}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** UC-11 version detail: metadata, features, validation metrics, evaluation history, file hash. */
function ModelDetailDialog({ model, onClose }: { model: ModelSummary; onClose: () => void }) {
  const detail = useModelDetail(model.id);
  const d = detail.data;
  const valMetrics = d?.validationMetrics;
  return (
    <Dialog wide title={`Chi tiết phiên bản · ${model.code}`}
      subtitle={`${algorithmName(model.algorithm)} · tải lên bởi ${model.uploadedBy} lúc ${dateTime(model.uploadedAt)}`}
      onClose={onClose}>
      <KeyValues items={[
        { label: "Thuật toán", value: algorithmName(model.algorithm), mono: false },
        { label: "Trạng thái", value: modelState(model).label, mono: false },
        { label: "Phiên bản dữ liệu", value: model.dataVersion },
        { label: "Phiên bản pipeline", value: model.pipelineVersion },
        { label: "MAE (phút)", value: metric(model.evaluation?.mae) },
        { label: "RMSE (phút)", value: metric(model.evaluation?.rmse) },
        { label: "R²", value: metric(model.evaluation?.r2, 3) },
        { label: "Bộ test", value: model.evaluation ? resultSource(model.evaluation) : "—" },
        ...(d?.packageSize ? [{ label: "Kích thước gói", value: bytes(d.packageSize) }] : []),
        ...(d?.trainingRows != null ? [{ label: "Số mẫu huấn luyện", value: d.trainingRows.toLocaleString("vi-VN") }] : []),
        ...(d?.tripsSha256 ? [{ label: "Mã băm SHA-256 (trips.txt)", value: `${d.tripsSha256.slice(0, 16)}…` }] : []),
      ]} />
      {valMetrics && Object.keys(valMetrics).length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className={css.small}>Chỉ số trên tập validation khi huấn luyện:</span>
          <div className="row" style={{ gap: 10 }}>
            {Object.entries(valMetrics).map(([k, v]) => (
              <span key={k} className="chip mono">{k}: {typeof v === "number" ? v.toFixed(3) : String(v)}</span>
            ))}
          </div>
        </div>
      )}
      <div className="stack" style={{ gap: 6 }}>
        <span className={css.small}>Danh sách {model.features.length} đặc trưng đầu vào:</span>
        <div className="row" style={{ gap: 6 }}>
          {model.features.map((f) => <span key={f} className="chip">{f}</span>)}
        </div>
      </div>
      {d?.evaluations && d.evaluations.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className={css.small}>Lịch sử đánh giá ({d.evaluations.length} lần):</span>
          <ul className={css.list}>
            {d.evaluations.slice(0, 5).map((job) => (
              <li key={job.id} className={css.listItem}>
                <span className="mono">{job.testSetCode} · v{job.testSetVersion}</span>
                <span className={`badge ${JOB_STATUS[job.status].tone}`}>{JOB_STATUS[job.status].label}</span>
                <span className={`mono ${css.small}`}>
                  {job.status === "SUCCEEDED" ? `MAE ${metric(job.mae)} · RMSE ${metric(job.rmse)} · R² ${metric(job.r2, 3)}` : job.message ?? ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className={css.footerActions}>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Đóng</button>
      </div>
    </Dialog>
  );
}

/** "test-hcm · v1 · 400 mẫu": the test set version and sample count behind one model's metrics. */
function resultSource(result: EvaluationSnapshot): string {
  const name = testSetName({ code: result.testSetCode, version: result.testSetVersion });
  return result.sampleCount == null ? name : `${name} · ${result.sampleCount} mẫu`;
}

/**
 * UC-09 step 2: the candidate's metrics under the test set version that produced them. The serving version stands
 * next to it only when both were evaluated on that version; otherwise its result is listed apart with its own source.
 */
function Comparison({ active, candidate, currentTestSet }: {
  active: ModelSummary | null;
  candidate: ModelSummary;
  currentTestSet: TestSetSummary | null;
}) {
  const result = candidate.evaluation;
  const activeResult = active?.evaluation ?? null;
  const sameSet = Boolean(activeResult && result && activeResult.testSetId === result.testSetId);
  const outdated = Boolean(result && currentTestSet && result.testSetId !== currentTestSet.id);
  const rows: { label: string; pick: (model: ModelSummary) => number | null | undefined; digits: number }[] = [
    { label: "MAE (phút)", pick: (model) => model.evaluation?.mae, digits: 2 },
    { label: "RMSE (phút)", pick: (model) => model.evaluation?.rmse, digits: 2 },
    { label: "R²", pick: (model) => model.evaluation?.r2, digits: 3 },
  ];
  return (
    <div className="stack" style={{ gap: 8 }}>
      <span className={css.small}>{result ? `Bộ test ${resultSource(result)}` : "Chưa có kết quả đánh giá"}</span>
      {outdated && currentTestSet && (
        <Alert tone="warn" title="Kết quả trên phiên bản bộ test cũ">
          Bộ test hiện hành là {testSetName(currentTestSet)}; {candidate.code} chưa có kết quả trên phiên bản này.
        </Alert>
      )}
      <table className="table">
        <thead>
          <tr>
            <th />
            {active && sameSet && <th>Đang dùng · {active.code}</th>}
            <th>Sẽ dùng · {candidate.code}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td>{row.label}</td>
              {active && sameSet && <td className="mono">{metric(row.pick(active), row.digits)}</td>}
              <td className="mono" style={{ fontWeight: 600 }}>{metric(row.pick(candidate), row.digits)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {active && !sameSet && (
        <span className={css.small}>
          Đang dùng · {active.code}: {activeResult
            ? `MAE ${metric(activeResult.mae)} phút trên bộ test ${resultSource(activeResult)}; khác phiên bản bộ test nên không đặt cạnh nhau.`
            : "chưa có kết quả đánh giá."}
        </span>
      )}
    </div>
  );
}
