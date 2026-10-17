import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";

import { Dropzone } from "../../components/Dropzone";
import { Icon } from "../../components/Icon";
import { Alert, Checks, ErrorAlert, Spinner } from "../../components/ui";
import { useAdminTestSets, useImportTestSet } from "../../lib/adminQueries";
import { TEST_SET_COLUMNS } from "../../lib/catalog";
import { checkTestSet, type TestSetCheck } from "../../lib/csv";
import { bytes } from "../../lib/format";
import { testSetName } from "../../lib/testSets";
import css from "../console.module.css";

const FORM_FIELDS = ["code", "version", "source"];

/** UC-11 steps 1–2 / FR-14: upload a CSV as a new test set version; the current version does not change. */
export function TestSetUploadPage() {
  const navigate = useNavigate();
  const testSets = useAdminTestSets();
  const upload = useImportTestSet();
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<TestSetCheck | null>(null);
  const [reading, setReading] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const [source, setSource] = useState("");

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
      setCheck(checkTestSet(await picked.text()));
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
              <input className="input" value={source} aria-invalid={Boolean(fieldError("source"))}
                placeholder="Lịch sử chuyến 15/09 – 30/09, tách khỏi train và validation"
                onChange={(event) => setSource(event.target.value)} />
              {fieldError("source") && <span className="field-error">{fieldError("source")}</span>}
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
              <h2 className={css.cardTitle} style={{ overflowWrap: "anywhere" }}>Kiểm tra {file.name}</h2>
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
          <ErrorAlert error={upload.error ?? testSets.error} />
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
