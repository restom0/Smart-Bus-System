import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import { DataView, EmptyState, ErrorAlert, Spinner, usePageTitle } from "../../components/ui";
import { useImportDetail, useImports } from "../../lib/adminQueries";
import { dateTime, shortDateTime } from "../../lib/format";
import type { ImportRow, ImportStatus } from "../../lib/types";
import css from "../console.module.css";

const STATUS: Record<ImportStatus, { label: string; tone: string }> = {
  SUCCEEDED: { label: "Thành công", tone: "badge-ok" },
  FAILED: { label: "Thất bại", tone: "badge-bad" },
  RUNNING: { label: "Đang nhập", tone: "badge-warn" },
};

function kindLabel(row: ImportRow): string {
  switch (row.kind) {
    case "LEGACY_SEED":
      return "Dữ liệu ban đầu · tuyến/trạm";
    case "STATIONS_CSV":
      return "Trạm (CSV)";
    case "EVALUATION_DATA":
      return `Dữ liệu đánh giá · ${row.testSetCode ?? "?"} v${row.testSetVersion ?? "?"}`;
  }
}

/** FR-08: every import with its counts, status and the reason for each rejected record. */
export function ImportsPage() {
  usePageTitle("Lịch sử nhập dữ liệu");
  const imports = useImports();
  const [params, setParams] = useSearchParams();
  const selectedId = Number(params.get("id")) || imports.data?.[0]?.id || null;
  const select = (row: ImportRow) => setParams({ id: String(row.id) }, { replace: true });

  return (
    <>
      <h1 className="page-title">Lịch sử nhập dữ liệu</h1>
      <ErrorAlert error={imports.error} onRetry={() => void imports.refetch()} />
      {imports.isPending ? <Spinner /> : (
        <div className={`${css.columns} ${css.columnsWide}`}>
          <DataView
            compact
            rows={imports.data ?? []}
            rowKey={(row) => row.id}
            rowClass={(row) => (row.id === selectedId ? "is-selected" : undefined)}
            empty={<EmptyState icon="history" title="Chưa có lần nhập dữ liệu" />}
            columns={[
              {
                header: "Nguồn",
                cell: (row) => (
                  <button type="button" className={css.linkButton} style={{ color: "var(--ink)", whiteSpace: "normal", textAlign: "left" }}
                    onClick={() => select(row)} aria-pressed={row.id === selectedId}>
                    {kindLabel(row)}
                    <span className={css.small} style={{ display: "block", fontWeight: 400 }}>{row.source}</span>
                  </button>
                ),
              },
              { header: "Bắt đầu", cell: (row) => <span className="mono">{shortDateTime(row.startedAt)}</span> },
              { header: "Kết thúc", cell: (row) => <span className="mono">{shortDateTime(row.finishedAt)}</span> },
              { header: "Nhận", align: "right", cell: (row) => <span className="mono">{row.receivedCount.toLocaleString("vi-VN")}</span> },
              { header: "Lỗi", align: "right", cell: (row) => <span className="mono">{row.errorCount}</span> },
              { header: "Trạng thái", cell: (row) => <span className={`badge ${STATUS[row.status].tone}`}>{STATUS[row.status].label}</span> },
            ]}
            card={(row) => (
              <>
                <div className="spread">
                  <strong>{kindLabel(row)}</strong>
                  <span className={`badge ${STATUS[row.status].tone}`}>{STATUS[row.status].label}</span>
                </div>
                <span className={css.small}>
                  <span className="mono">{dateTime(row.startedAt)}</span> · nhận {row.receivedCount} · lỗi {row.errorCount}
                </span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => select(row)}>Xem chi tiết</button>
              </>
            )}
          />
          {selectedId !== null && <ImportDetailPanel key={selectedId} importId={selectedId} />}
        </div>
      )}
    </>
  );
}

/** Every rejected record is stored; they are shown a page at a time, by line. */
function ImportDetailPanel({ importId }: { importId: number }) {
  const [page, setPage] = useState(0);
  const detail = useImportDetail(importId, page);
  if (detail.isPending) return <section className="card"><Spinner /></section>;
  if (detail.error || !detail.data) return <ErrorAlert error={detail.error} onRetry={() => void detail.refetch()} />;
  const { job, errors, pageSize, storedErrors } = detail.data;
  const downloadErrors = () => {
    const header = "line_no,field,message";
    const rows = errors.map((e) => [
      e.lineNo ?? "",
      `"${(e.field ?? "").replace(/"/g, '""')}"`,
      `"${e.message.replace(/"/g, '""')}"`,
    ].join(","));
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `import-errors-${job.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const shown = detail.data.page;
  const pages = Math.max(1, Math.ceil(storedErrors / pageSize));
  const first = shown * pageSize + 1;
  const fixLink = job.kind === "EVALUATION_DATA"
    ? { to: "/admin/test-sets/new", label: "Nhập lại bộ test" }
    : { to: `/admin/data?tab=${job.kind === "STATIONS_CSV" ? "stations" : "routes"}`, label: "Mở dữ liệu xe buýt để sửa" };
  return (
    <section className="card" aria-label="Chi tiết lần nhập">
      <div className="stack" style={{ gap: 4 }}>
        <h2 className={css.cardTitle}>Lần nhập {kindLabel(job).toLowerCase()}</h2>
        <span className={`mono ${css.small}`}>{dateTime(job.startedAt)} → {dateTime(job.finishedAt)} · {job.createdBy}</span>
      </div>
      <div className={css.stats}>
        <div className={css.stat}>
          <span className={css.statLabel}>Bản ghi nhận được</span>
          <span className={css.statValue}>{job.receivedCount.toLocaleString("vi-VN")}</span>
        </div>
        <div className={`${css.stat} ${job.errorCount > 0 ? css.statBad : ""}`}>
          <span className={css.statLabel}>Bản ghi lỗi</span>
          <span className={css.statValue}>{job.errorCount}</span>
        </div>
      </div>
      {errors.length > 0 ? (
        <>
          {storedErrors < job.errorCount && (
            <p className={css.small}>Lần nhập này chỉ lưu chi tiết {storedErrors} bản ghi lỗi đầu tiên.</p>
          )}
          {pages > 1 && (
            <div className="spread">
              <span className={`mono ${css.small}`}>
                Lỗi {first.toLocaleString("vi-VN")}–{(first + errors.length - 1).toLocaleString("vi-VN")} / {storedErrors.toLocaleString("vi-VN")}
              </span>
              <span className="row">
                <button type="button" className="btn btn-secondary btn-sm" disabled={shown === 0 || detail.isFetching}
                  onClick={() => setPage(shown - 1)}>
                  Trang trước
                </button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={shown >= pages - 1 || detail.isFetching}
                  onClick={() => setPage(shown + 1)}>
                  Trang sau
                </button>
              </span>
            </div>
          )}
          <ul className={css.issues}>
            {errors.map((error, index) => (
              <li key={index}>
                <span className={css.issueWhere}>
                  {error.lineNo != null ? `dòng ${error.lineNo}` : "toàn file"}{error.field ? ` · ${error.field}` : ""}
                </span>
                <span className={css.issueText}>{error.message}</span>
              </li>
            ))}
          </ul>
          <p className={css.small}>Bản ghi lỗi không được đưa vào dữ liệu tra cứu.</p>
          <div className="row" style={{ gap: 10 }}>
            <Link to={fixLink.to} className="btn btn-secondary" style={{ color: "var(--ink)" }}>
              {fixLink.label}
            </Link>
            <button type="button" className="btn btn-secondary" onClick={downloadErrors}>
              Tải file lỗi (.csv)
            </button>
          </div>
        </>
      ) : <p className={css.small}>Không có bản ghi lỗi.</p>}
    </section>
  );
}
