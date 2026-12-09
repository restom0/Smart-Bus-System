import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";

import { Dropzone } from "../../components/Dropzone";
import { Icon } from "../../components/Icon";
import { Alert, Checks, ErrorAlert, Spinner, usePageTitle } from "../../components/ui";
import { useAdminTestSets, useImportTestSet } from "../../lib/adminQueries";
import { TEST_SET_COLUMNS } from "../../lib/catalog";
import { checkTestSet, type TestSetCheck } from "../../lib/csv";
import { bytes } from "../../lib/format";
import { testSetName } from "../../lib/testSets";
import css from "../console.module.css";

const FORM_FIELDS = ["code", "version", "source"];
const SOURCE_PRESETS = [
  "Kaggle HCMC Bus GPS (tách holdout theo thời gian)",
  "Dữ liệu GPS thực tế TP.HCM (tách khỏi train/val)",
  "Xuất từ pipeline Spark Batch (gold/splits)",
  "Khác",
];

function extractTimeRange(csvText: string): string | null {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return null;
  const header = lines[0].split(",").map((c) => c.trim());
  const idx = header.indexOf("observed_at") >= 0 ? header.indexOf("observed_at") : header.indexOf("service_date");
  if (idx < 0) return null;
  let minTs = "";
  let maxTs = "";
  for (let i = 1; i < lines.length; i++) {
    const val = lines[i].split(",")[idx]?.trim();
    if (!val) continue;
    if (!minTs || val < minTs) minTs = val;
    if (!maxTs || val > maxTs) maxTs = val;
  }
  return minTs && maxTs ? `${minTs.slice(0, 16).replace("T", " ")} → ${maxTs.slice(0, 16).replace("T", " ")}` : null;
}

/** UC-11 steps 1–2 / FR-14: upload a CSV as a new test set version; the current version does not change. */
export function TestSetUploadPage() {
  usePageTitle("Nhập bộ test");
  const navigate = useNavigate();
  const testSets = useAdminTestSets();
  const upload = useImportTestSet();
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<TestSetCheck | null>(null);
  const [timeRange, setTimeRange] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const [sourcePreset, setSourcePreset] = useState(SOURCE_PRESETS[0]);
  const [customSource, setCustomSource] = useState("");
  const source = sourcePreset === "Khác" ? customSource : sourcePreset;

  const sets = testSets.data ?? [];
  const current = sets.find((set) => set.current);
  const codeValue = code ?? current?.code ?? sets[0]?.code ?? "";
  const cleanCode = codeValue.trim().toLowerCase();
  const nextVersion = sets.filter((set) => set.code === cleanCode).reduce((max, set) => Math.max(max, set.version), 0) + 1;
  const versionValue = version ?? String(nextVersion);
  const versionNumber = Number(versionValue.trim().replace(/^v/i, "")) || 0;

  const outcome = upload.data;
  const rejected = outcome && !outcome.accepted ? outcome.errors : [];
  const fieldError = (field: string) => rejected.find((error) => error.field === field && error.lineNo === null)?.message;
  const fileErrors = rejected.filter((error) => !(error.lineNo === null && FORM_FIELDS.includes(error.field ?? "")));

  const choose = async (picked: File) => {
    upload.reset();
    setFile(picked);
    setReading(true);
    try {
      const text = await picked.text();
      setCheck(checkTestSet(text));
      setTimeRange(extractTimeRange(text));
    } finally {
      setReading(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!file) return;
    upload.mutate({ file, code: codeValue, version: versionNumber, source }, {
      onSuccess: (result) => {
        if (result.accepted && result.testSet) {
          navigate(`/admin/test-sets/${result.testSet.id}`, { state: { created: true } });
        }
      },
    });
  };

  return (
    <>
      <Link to="/admin/test-sets" className="link-back"><Icon name="back" size={16} />Dữ liệu đánh giá</Link>
      <h1 className="page-title">Nhập bộ test</h1>
      <form className={css.columns} onSubmit={submit} noValidate>
        <div className="stack" style={{ gap: 16 }}>
          <Dropzone accept=".csv,text/csv" icon="flask" title="Kéo thả hoặc chọn file bộ test (.csv)"
            hint="Mỗi dòng là một mẫu: các cột đặc trưng và nhãn số phút còn lại" onFile={(picked) => void choose(picked)} />
          <div className="row" style={{ gap: 8, fontSize: 14 }}>
            <span className={css.small}>Chưa có file đúng định dạng?</span>
            <a href="/test-template.csv" download="test-template.csv" style={{ fontWeight: 600 }}>
              Tải file mẫu test-template.csv
            </a>
          </div>
          <section className="card">
            <h2 className={css.cardTitle}>Thông tin phiên bản</h2>
            <div className="field">
              File đã chọn
              {file ? (
                <span className="chip" style={{ alignSelf: "flex-start", height: 36, padding: "0 12px",
                  background: "var(--primary-soft)", border: "1px solid var(--primary)", fontSize: 13 }}>
                  {file.name}
                </span>
              ) : <span className={css.small} style={{ fontWeight: 400 }}>Chưa chọn file</span>}
            </div>
            <div className="grid-auto" style={{ gap: 14 }}>
              <label className="field">
                Mã bộ test
                <input className="input mono" value={codeValue} placeholder="test-hcm" aria-invalid={Boolean(fieldError("code"))}
                  onChange={(event) => setCode(event.target.value)} />
                {fieldError("code") && <span className="field-error">{fieldError("code")}</span>}
              </label>
              <label className="field">
                Phiên bản
                <input className="input mono" value={versionValue} inputMode="numeric" aria-invalid={Boolean(fieldError("version"))}
                  onChange={(event) => setVersion(event.target.value)} />
                {fieldError("version") && <span className="field-error">{fieldError("version")}</span>}
              </label>
            </div>
            <label className="field">
              Nguồn dữ liệu
              <select className="select" value={sourcePreset} aria-invalid={Boolean(fieldError("source"))}
                onChange={(event) => setSourcePreset(event.target.value)}>
                {SOURCE_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>{preset}</option>
                ))}
              </select>
              {sourcePreset === "Khác" && (
                <input className="input" value={customSource} aria-invalid={Boolean(fieldError("source"))}
                  placeholder="Mô tả nguồn dữ liệu (tách khỏi train và validation)"
                  onChange={(event) => setCustomSource(event.target.value)} />
              )}
              {fieldError("source") && <span className="field-error">{fieldError("source")}</span>}
            </label>
            <label className="field">
              Khoảng thời gian
              <input className="input mono" readOnly value={timeRange ?? "Tự động tính từ cột observed_at sau khi chọn file"} />
            </label>
          </section>
        </div>

        <section className="card" aria-live="polite">
          {!file ? (
            <>
              <h2 className={css.cardTitle}>Kiểm tra dữ liệu</h2>
              <p className={css.small}>Chọn file CSV để kiểm tra trước khi lưu thành phiên bản mới.</p>
            </>
          ) : (
            <div className="spread">
              <h2 className={css.cardTitle} style={{ overflowWrap: "break-word" }}>Kiểm tra {file.name}</h2>
              <span className={`mono ${css.small}`}>{bytes(file.size)}</span>
            </div>
          )}
          {reading && <Spinner label="Đang đọc file" />}
          {check && !reading && (
            <>
              <Checks items={check.checks} />
              <div className="row" style={{ gap: 10, fontSize: 14, color: "var(--muted)" }}>
                <Icon name="info" color="var(--primary)" />
                Không trùng chuyến với train và validation: hệ thống kiểm tra khi lưu
              </div>
            </>
          )}
          <div className="stack" style={{ gap: 8 }}>
            <span className={css.small}>Cột bắt buộc</span>
            <div className={css.tags}>
              {TEST_SET_COLUMNS.map((column) => <span key={column} className={css.tag}>{column}</span>)}
            </div>
          </div>
          {check && !reading && !outcome && (check.valid ? (
            <Alert tone="ok" title="Bộ test hợp lệ">
              Lưu thành {cleanCode || "…"} · v{versionNumber || "…"}.{" "}
              {current ? `Bộ test hiện hành vẫn là ${testSetName(current)} cho tới khi Admin thiết lập.`
                : "Sau khi lưu, đặt phiên bản này làm hiện hành để bắt đầu đánh giá."}
            </Alert>
          ) : (
            <Alert tone="bad" title="Bộ test chưa hợp lệ">Sửa file rồi chọn lại; phiên bản chưa được lưu.</Alert>
          ))}
          {outcome && !outcome.accepted && (
            <Alert tone="bad" title={`Không lưu được: ${outcome.errorCount} lỗi`}>
              {fileErrors.length > 0 && (
                <ul style={{ margin: "4px 0", paddingLeft: 18 }}>
                  {fileErrors.slice(0, 8).map((error, index) => (
                    <li key={index}>
                      {error.lineNo != null && `Dòng ${error.lineNo}: `}{error.message}
                    </li>
                  ))}
                </ul>
              )}
              <Link to={`/admin/imports?id=${outcome.importJobId}`}>Xem trong Lịch sử nhập dữ liệu</Link>
            </Alert>
          )}
          {upload.isPending && (
            <div className="stack" style={{ gap: 6 }}>
              <span className={css.small}>Đang tải lên và kiểm tra dữ liệu trên máy chủ…</span>
              <div className="progress-track" role="progressbar" aria-label="Tiến độ tải lên bộ test">
                <div className="progress-fill" style={{ width: "65%" }} />
              </div>
            </div>
          )}
          <ErrorAlert error={upload.error ?? testSets.error} onRetry={() => void testSets.refetch()} />
          <div className="row">
            <button type="submit" className="btn btn-primary"
              disabled={!file || !check?.valid || reading || upload.isPending}>
              {upload.isPending ? "Đang lưu…" : `Lưu phiên bản v${versionNumber || "?"}`}
            </button>
            <Link to="/admin/test-sets" className="btn btn-secondary" style={{ color: "var(--ink)" }}>Hủy</Link>
          </div>
        </section>
      </form>
    </>
  );
}
