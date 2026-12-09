import { Link } from "react-router";

import { Icon } from "../../components/Icon";
import { DataView, EmptyState, ErrorAlert, Spinner } from "../../components/ui";
import { useAdminTestSets } from "../../lib/adminQueries";
import { date } from "../../lib/format";
import { testSetRange, testSetState } from "../../lib/testSets";
import css from "../console.module.css";
import { CardAction, CardFacts } from "./cards";

/** UC-11: the Admin's evaluation data versions; exactly one is current. */
export function TestSetsPage() {
  const testSets = useAdminTestSets();
  const current = testSets.data?.find((set) => set.current);
  return (
    <>
      <div className={css.header}>
        <div>
          <h1 className="page-title">Dữ liệu đánh giá</h1>
          <p className={css.subtitle}>
            Đúng một phiên bản là bộ test hiện hành; mọi gói hợp lệ tự động được đánh giá trên phiên bản đó.
          </p>
        </div>
        <Link to="/admin/test-sets/new" className="btn btn-primary"><Icon name="upload" />Nhập bộ test</Link>
      </div>
      <ErrorAlert error={testSets.error} />
      {testSets.isPending ? <Spinner /> : (
        <>
          {current ? (
            <div className={css.banner}>
              <span className={css.bannerIcon}><Icon name="flask" size={22} /></span>
              <div className={css.grow}>
                <div className={css.bannerTitle}>
                  {current.code} · v{current.version}
                  <span className="badge badge-ok" style={{ fontFamily: "var(--font)" }}>Hiện hành</span>
                </div>
                <span className={css.small}>
                  {current.rowCount.toLocaleString("vi-VN")} mẫu · thiết lập {date(current.createdAt)} · {current.evaluationCount} mô hình đã đánh giá
                </span>
              </div>
              <Link to="/admin/models" className="btn btn-secondary">Xem kết quả mô hình</Link>
            </div>
          ) : (
            <div className={`${css.banner} ${css.bannerNeutral}`}>
              <span className={css.bannerIcon} style={{ background: "var(--warning-soft)", color: "var(--warning)" }}>
                <Icon name="warning" size={22} />
              </span>
              <div className={css.grow}>
                <strong>Chưa có bộ test hiện hành</strong>
                <p className={css.small}>Gói mô hình hợp lệ chờ đánh giá cho tới khi một phiên bản được đặt làm hiện hành.</p>
              </div>
            </div>
          )}
          <DataView
            rows={testSets.data ?? []}
            rowKey={(set) => set.id}
            empty={
              <EmptyState icon="flask" title="Chưa có bộ test">
                Nhập file CSV gồm các cột đặc trưng và nhãn số phút còn lại.
              </EmptyState>
            }
            columns={[
              {
                header: "Mã · phiên bản",
                cell: (set) => (
                  <span className="stack" style={{ gap: 2 }}>
                    <span className={css.code}>{set.code} · v{set.version}</span>
                    <span className={`mono ${css.small}`}>{testSetRange(set)}</span>
                  </span>
                ),
              },
              { header: "Nguồn", cell: (set) => <span className="mono" style={{ fontSize: 13 }}>{set.fileName}</span> },
              { header: "Số mẫu", cell: (set) => <span className="mono">{set.rowCount}</span> },
              { header: "Trạng thái", cell: (set) => <span className={`badge ${testSetState(set).tone}`}>{testSetState(set).label}</span> },
              { header: "Lần đánh giá", cell: (set) => (set.evaluationCount > 0 ? `${set.evaluationCount} lần` : "Chưa có") },
              {
                header: "",
                align: "right",
                cell: (set) => <Link to={`/admin/test-sets/${set.id}`} className="btn btn-secondary btn-sm">Xem</Link>,
              },
            ]}
            card={(set) => (
              <>
                <div className="spread" style={{ alignItems: "flex-start" }}>
                  <span className="stack" style={{ gap: 2 }}>
                    <span className={css.code}>{set.code} · v{set.version}</span>
                    <span className={`mono ${css.small}`}>{set.fileName}</span>
                  </span>
                  <span className={`badge ${testSetState(set).tone}`}>{testSetState(set).label}</span>
                </div>
                <CardFacts facts={[["Số mẫu", set.rowCount], ["Lần đánh giá", set.evaluationCount > 0 ? `${set.evaluationCount} lần` : "Chưa có"]]} />
                <CardAction to={`/admin/test-sets/${set.id}`} label="Xem chi tiết" />
              </>
            )}
          />
        </>
      )}
    </>
  );
}
