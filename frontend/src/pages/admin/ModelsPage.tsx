import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Icon } from "../../components/Icon";
import { Alert, DataView, Dialog, EmptyState, ErrorAlert, Spinner } from "../../components/ui";
import { useActivateModel, useActivations, useCurrentTestSet, useModels, useRollbackModel } from "../../lib/adminQueries";
import { algorithmName } from "../../lib/catalog";
import { dateTime, metric } from "../../lib/format";
import { modelState } from "../../lib/labels";
import { testSetName } from "../../lib/testSets";
import type { EvaluationSnapshot, ModelSummary, TestSetSummary } from "../../lib/types";
import css from "../console.module.css";

/** UC-09 / FR-10: activate an evaluated Random Forest, roll back, and keep the activation history. */
export function ModelsPage() {
  const client = useQueryClient();
  const models = useModels();
  const activations = useActivations();
  const currentTestSet = useCurrentTestSet();
  const activate = useActivateModel();
  const rollback = useRollbackModel();
  const [candidateId, setCandidateId] = useState<number | null>(null);
  const [rollingBack, setRollingBack] = useState(false);

  const active = models.data?.find((model) => model.active);
  const latest = activations.data?.[0];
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
    if (model.family !== "RANDOM_FOREST") return <span className={css.small}>Chỉ kích hoạt Random Forest</span>;
    if (model.status === "PENDING_EVALUATION") {
      return <span className={css.small}>{model.statusReason ? "Chờ bộ test hiện hành" : "Đang tự động đánh giá"}</span>;
    }
    if (model.status === "EVALUATION_FAILED") return <span className={css.small}>Không kích hoạt được</span>;
    return (
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => {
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
      <h1 className="page-title">Phiên bản mô hình</h1>
      <ErrorAlert error={models.error ?? activations.error} />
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
            { header: "Phiên bản", cell: (model) => <span className={css.code}>{model.code}</span> },
            { header: "Thuật toán", cell: (model) => algorithmName(model.algorithm) },
            { header: "Trạng thái", cell: (model) => <span className={`badge ${modelState(model).tone}`}>{modelState(model).label}</span> },
            { header: "MAE (phút)", cell: (model) => <span className="mono">{metric(model.evaluation?.mae)}</span> },
            { header: "RMSE (phút)", cell: (model) => <span className="mono">{metric(model.evaluation?.rmse)}</span> },
            { header: "R²", cell: (model) => <span className="mono">{metric(model.evaluation?.r2, 3)}</span> },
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
                </span>
              </li>
            ))}
          </ol>
        ) : <p className={css.small}>Chưa có lần kích hoạt nào.</p>}
      </section>

      {candidate && (
        <Dialog wide title={`Kích hoạt ${candidate.code}?`} onClose={() => setCandidateId(null)}
          subtitle={`Mọi yêu cầu dự đoán sau thời điểm chuyển sẽ dùng ${candidate.code}.`}>
          <Comparison active={active ?? null} candidate={candidate} currentTestSet={currentTestSet.data ?? null} />
          <p className={css.small}>
            Hệ thống chạy thử {candidate.code} trên mẫu đầu vào chuẩn trước khi chuyển; nếu lỗi,
            {active ? ` ${active.code}` : " hệ thống"} tiếp tục phục vụ như cũ.
          </p>
          <ErrorAlert error={activate.error} />
          <div className={css.footerActions}>
            <button type="button" className="btn btn-secondary" onClick={() => setCandidateId(null)}>Hủy</button>
            <button type="button" className="btn btn-primary" disabled={activate.isPending || !inSync}
              onClick={() => activate.mutate({ modelId: candidate.id, expectedActivationId },
                { onSuccess: () => setCandidateId(null) })}>
              {activate.isPending ? "Đang chạy thử…" : `Kích hoạt ${candidate.code}`}
            </button>
          </div>
        </Dialog>
      )}

      {rollingBack && (
        <Dialog danger title={previousCode ? `Khôi phục ${previousCode}?` : "Khôi phục phiên bản trước"}
          onClose={() => setRollingBack(false)}
          subtitle={active && previousCode ? `${active.code} ngừng phục vụ nhưng vẫn được lưu.` : undefined}>
          <p style={{ fontSize: 14 }}>
            {previousCode
              ? `${previousCode} sẽ phục vụ mọi yêu cầu dự đoán sau thời điểm chuyển. Lần khôi phục được ghi vào lịch sử kích hoạt.`
              : models.isFetching || activations.isFetching
                ? "Đang tải lại lịch sử kích hoạt…"
                : "Không còn phiên bản trước để khôi phục."}
          </p>
          <ErrorAlert error={rollback.error} />
          <div className={css.footerActions}>
            <button type="button" className="btn btn-secondary" onClick={() => setRollingBack(false)}>Hủy</button>
            <button type="button" className="btn btn-primary" disabled={rollback.isPending || !previousCode}
              onClick={() => rollback.mutate(expectedActivationId, { onSuccess: () => setRollingBack(false) })}>
              {previousCode ? `Khôi phục ${previousCode}` : "Khôi phục"}
            </button>
          </div>
        </Dialog>
      )}
    </>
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
