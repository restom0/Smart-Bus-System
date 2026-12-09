import { useState } from "react";
import { Link } from "react-router";

import { Dropzone } from "../../components/Dropzone";
import { Alert, Checks, ErrorAlert, InfoPopover, KeyValues, Spinner, usePageTitle } from "../../components/ui";
import { useModels, useUploadModel } from "../../lib/adminQueries";
import { algorithmName } from "../../lib/catalog";
import { bytes, date, dateTime } from "../../lib/format";
import { modelState, uploadStageLabel } from "../../lib/labels";
import css from "../console.module.css";

interface Attempt {
  fileName: string;
  reason: string;
  at: string;
}

const ATTEMPTS_KEY = "smartbus.rejected-uploads";

/** Rejected packages are not stored on the server (FR-11), so this tab remembers them for the session. */
function readAttempts(): Attempt[] {
  try {
    return JSON.parse(sessionStorage.getItem(ATTEMPTS_KEY) ?? "[]") as Attempt[];
  } catch {
    return [];
  }
}

function writeAttempts(attempts: Attempt[]) {
  try {
    sessionStorage.setItem(ATTEMPTS_KEY, JSON.stringify(attempts));
  } catch {
    // storage unavailable: the list lives only in memory
  }
}

/** UC-07 / FR-11: upload a model package; valid ones are stored and evaluated automatically (FR-12). */
export function ModelImportPage() {
  usePageTitle("Nhập mô hình");
  const upload = useUploadModel();
  const models = useModels();
  const [fileName, setFileName] = useState<string | null>(null);
  const [attempts, setAttempts] = useState<Attempt[]>(readAttempts);
  const result = upload.data;
  // The upload response is a snapshot; follow the model list so the state label moves on to "Đã đánh giá".
  const savedModel = result?.model ? models.data?.find((model) => model.id === result.model?.id) ?? result.model : null;

  const send = (file: File) => {
    setFileName(file.name);
    upload.mutate(file, {
      onSuccess: (outcome) => {
        if (outcome.accepted) return;
        const failed = outcome.checks.find((check) => !check.passed);
        const next = [{ fileName: outcome.fileName, reason: failed?.detail ?? failed?.label ?? "Gói không hợp lệ",
          at: new Date().toISOString() }, ...attempts].slice(0, 5);
        setAttempts(next);
        writeAttempts(next);
      },
    });
  };

  const recent = [
    ...attempts.map((attempt) => ({ key: `a-${attempt.at}`, at: attempt.at, title: attempt.fileName,
      badge: { label: "Từ chối", tone: "badge-bad" }, detail: attempt.reason })),
    ...(models.data ?? []).slice(0, 6).map((model) => ({ key: `m-${model.id}`, at: model.uploadedAt, title: model.code,
      badge: modelState(model), detail: `${algorithmName(model.algorithm)} · nhập ${dateTime(model.uploadedAt)}` })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6);

  return (
    <>
      <h1 className="page-title">Nhập mô hình</h1>
      <div className={`${css.columns} ${css.columnsWide}`}>
        <div className="stack" style={{ gap: 16 }}>
          <Dropzone accept=".zip,application/zip" icon="upload" title="Kéo thả hoặc chọn gói mô hình (.zip)"
            hint="Gói gồm model.onnx và metadata.json" disabled={upload.isPending} onFile={send} />
          {upload.isPending && (
            <section className="card stack" style={{ gap: 6 }} aria-live="polite">
              <Spinner label={uploadStageLabel(fileName ?? "gói mô hình", upload.job)} />
              {upload.job && (
                <p className={css.small}>
                  Gói lớn có thể mất vài phút. Có thể rời trang: máy chủ vẫn xử lý, gói hợp lệ sẽ hiện ở “Lần nhập gần đây”.
                </p>
              )}
            </section>
          )}
          <ErrorAlert error={upload.error} />
          {result && !upload.isPending && (
            <section className="card" aria-live="polite">
              <div className="spread">
                <h2 className={css.cardTitle} style={{ overflowWrap: "break-word" }}>Kiểm tra {result.fileName}</h2>
                <span className={`mono ${css.small}`}>{bytes(result.sizeBytes)}</span>
              </div>
              <Checks items={result.checks} />
              {result.accepted && result.model ? (
                <>
                  <Alert tone="ok" title={`Đã lưu ${result.model.code} · ${modelState(savedModel ?? result.model).label}`}>
                    {result.evaluationNote} Phiên bản đang kích hoạt không đổi.
                  </Alert>
                  <KeyValues items={[
                    { label: "Thuật toán", value: result.model.algorithm },
                    {
                      label: "Đặc trưng",
                      value: (
                        <InfoPopover label={`${result.model.features.length} đặc trưng`} title="Danh sách đặc trưng">
                          <div className={css.tags}>
                            {result.model.features.map((feature) => <span key={feature} className={css.tag}>{feature}</span>)}
                          </div>
                        </InfoPopover>
                      ),
                    },
                    { label: "Phiên bản dữ liệu", value: result.model.dataVersion },
                    { label: "Phiên bản pipeline", value: result.model.pipelineVersion },
                    ...(result.model.trainedAt ? [{ label: "Ngày huấn luyện", value: date(result.model.trainedAt) }] : []),
                    ...(result.model.hyperparameters && Object.keys(result.model.hyperparameters).length > 0
                      ? [{
                        label: "Siêu tham số",
                        value: Object.entries(result.model.hyperparameters)
                          .map(([k, v]) => `${k}=${String(v)}`)
                          .join(", "),
                      }]
                      : []),
                  ]} />
                  <Link to="/ds/results" className="btn btn-primary" style={{ alignSelf: "flex-start" }}>Xem kết quả đánh giá</Link>
                </>
              ) : (
                <>
                  {/* Figma 64-3988: rejection names the package and offers "Chọn gói khác". */}
                  <Alert tone="bad" title={`Từ chối gói ${result.fileName.replace(/\.zip$/i, "")}`}>
                    Gói không được lưu; phiên bản đang kích hoạt không đổi. Sửa gói theo các điều kiện chưa đạt rồi tải lại.
                  </Alert>
                  <button type="button" className="btn btn-primary" style={{ alignSelf: "flex-start" }}
                    onClick={() => {
                      upload.reset();
                      document.querySelector<HTMLInputElement>('input[type=file][accept*=".zip"]')?.click();
                    }}>
                    Chọn gói khác
                  </button>
                </>
              )}
            </section>
          )}
        </div>

        <section className="card">
          <h2 className={css.cardTitle}>Lần nhập gần đây</h2>
          <ErrorAlert error={models.error} onRetry={() => void models.refetch()} />
          {recent.length === 0 ? <p className={css.small}>Chưa có lần nhập nào.</p> : (
            <ul className={css.list}>
              {recent.map((item) => (
                <li key={item.key} className={css.listItem} style={{ flexDirection: "column", alignItems: "stretch", gap: 4 }}>
                  <div className="spread">
                    <span className={css.code}>{item.title}</span>
                    <span className={`badge ${item.badge.tone}`}>{item.badge.label}</span>
                  </div>
                  <span className={css.small}>{item.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
