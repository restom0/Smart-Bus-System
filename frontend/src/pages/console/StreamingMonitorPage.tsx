import { Link } from "react-router";

import { Alert, DataView, ErrorAlert, Spinner, usePageTitle } from "../../components/ui";
import { useStreamingHealth } from "../../lib/adminQueries";
import { useAuth } from "../../lib/auth";
import { dateTime } from "../../lib/format";
import css from "../console.module.css";

/** C4 (P1-7, Big Data Ch.10 & Smart System Ch.10): Streaming throughput, latency, skew, DLQ & prediction drift monitor. */
export function StreamingMonitorPage() {
  usePageTitle("Giám sát luồng & độ lệch");
  const { user } = useAuth();
  const role = user?.role ?? "ADMIN";
  const health = useStreamingHealth(role);
  const d = health.data;

  return (
    <>
      <div className={css.header}>
        <div>
          <h1 className="page-title">Giám sát luồng &amp; độ lệch mô hình</h1>
          <p className={css.subtitle}>
            Theo dõi thông lượng Spark Structured Streaming, độ trễ micro-batch, hàng đợi lỗi (DLQ) và cảnh báo độ lệch dự đoán theo tuyến.
          </p>
        </div>
        {d && <span className={`badge badge-muted mono`}>Nguồn: {d.sourceMode}</span>}
      </div>

      <ErrorAlert error={health.error} onRetry={() => void health.refetch()} />
      {health.isPending ? <Spinner /> : d && (
        <>
          {d.anyDriftAlert && (
            <Alert tone="warn" title="Cảnh báo độ lệch dự đoán (Concept Drift)">
              {d.driftRecommendation ?? "Độ lệch MAE vượt ngưỡng 3,0 phút trên một số tuyến."}
              {role === "ADMIN" && (
                <>
                  {" "}
                  <Link to="/admin/models" style={{ fontWeight: 600 }}>Mở quản lý mô hình để khôi phục</Link>
                </>
              )}
            </Alert>
          )}

          <div className="grid-auto" style={{ ["--min" as string]: "200px" }}>
            <section className="card card-tight">
              <span className={css.small}>Xe đang hoạt động</span>
              <strong className="mono" style={{ fontSize: 24 }}>{d.activeVehicles}</strong>
              <span className={css.small}>Cập nhật {dateTime(d.generatedAt)}</span>
            </section>
            <section className="card card-tight">
              <span className={css.small}>Thông lượng vào / xử lý</span>
              <strong className="mono" style={{ fontSize: 22 }}>
                {d.inputRowsPerSec.toFixed(1)} / {d.processedRowsPerSec.toFixed(1)}
              </strong>
              <span className={css.small}>bản ghi / giây</span>
            </section>
            <section className="card card-tight">
              <span className={css.small}>Độ trễ trigger (P50 / P95)</span>
              <strong className="mono" style={{ fontSize: 22 }}>
                {Math.round(d.triggerLatencyP50Ms)} / {Math.round(d.triggerLatencyP95Ms)} ms
              </strong>
              <span className={css.small}>Độ lệch event-time: {d.eventSkewP50Sec.toFixed(1)}s / {d.eventSkewP95Sec.toFixed(1)}s</span>
            </section>
            <section className="card card-tight">
              <span className={css.small}>Chất lượng luồng</span>
              <strong className="mono" style={{ fontSize: 22 }}>
                DLQ {d.dlqCorruptCount} · Trùng {d.duplicateFilteredCount}
              </strong>
              <span className={css.small}>Rớt watermark muộn: {d.watermarkLateDrops}</span>
            </section>
          </div>

          <section className="card card-tight">
            <h2 className={css.cardTitle}>Tỷ lệ phân loại bản ghi GPS</h2>
            <div className="bar-chart" role="img" aria-label="Tỷ lệ phân loại bản ghi GPS">
              {[
                { label: "Khớp tuyến hợp lệ", value: d.okShare, primary: true },
                { label: "Ngoài lộ trình (off-route)", value: d.offRouteShare, primary: false },
                { label: "Chưa định danh xe", value: d.unknownVehicleShare, primary: false },
              ].map((item) => (
                <div key={item.label} className="bar-row">
                  <span className="bar-label">{item.label}</span>
                  <div className="bar-track">
                    <div className={`bar-fill${item.primary ? " bar-fill-primary" : ""}`}
                      style={{ width: `${Math.max(2, item.value * 100)}%` }} />
                  </div>
                  <span className="mono" style={{ textAlign: "right", fontWeight: 600 }}>
                    {(item.value * 100).toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <div className="spread">
              <h2 className={css.cardTitle}>Độ lệch dự đoán theo tuyến (Small Multiples)</h2>
              <span className={css.small}>Ngưỡng cảnh báo: ΔMAE &gt; 3,0 phút</span>
            </div>
            <DataView
              compact
              rows={d.routeDrift}
              rowKey={(r) => r.routeId}
              empty={<p className={css.small}>Chưa có dữ liệu đối chiếu dự đoán sau chuyến từ kho dữ liệu.</p>}
              columns={[
                { header: "Tuyến", cell: (r) => <strong className="mono">Tuyến {r.routeCode || r.routeId}</strong> },
                { header: "Mẫu", cell: (r) => <span className="mono">{r.sampleCount.toLocaleString("vi-VN")}</span>, align: "right" },
                { header: "MAE chuẩn", cell: (r) => <span className="mono">{r.baselineMaeMin.toFixed(2)} phút</span>, align: "right" },
                { header: "MAE hiện tại", cell: (r) => <span className="mono">{r.maeMin.toFixed(2)} phút</span>, align: "right" },
                {
                  header: "Độ lệch",
                  cell: (r) => (
                    <span className={`badge ${r.driftAlert ? "badge-bad" : "badge-ok"} mono`}>
                      {r.maeDriftMin >= 0 ? "+" : ""}{r.maeDriftMin.toFixed(2)} phút
                    </span>
                  ),
                  align: "right",
                },
                {
                  header: "Xu hướng gần đây",
                  cell: (r) => <MiniSparkline series={r.recentMaeSeries} alert={r.driftAlert} />,
                },
              ]}
              card={(r) => (
                <div className="spread">
                  <span>Tuyến {r.routeCode || r.routeId} ({r.sampleCount} mẫu)</span>
                  <span className="mono">MAE {r.maeMin.toFixed(2)} ({r.maeDriftMin >= 0 ? "+" : ""}{r.maeDriftMin.toFixed(2)})</span>
                </div>
              )}
            />
          </section>
        </>
      )}
    </>
  );
}

function MiniSparkline({ series, alert }: { series: number[]; alert: boolean }) {
  if (!series || series.length < 2) return <span className={css.small}>—</span>;
  const max = Math.max(...series, 1);
  const min = Math.min(...series, 0);
  const span = Math.max(max - min, 0.1);
  const pts = series
    .map((v, i) => `${(i / (series.length - 1)) * 76 + 2},${22 - ((v - min) / span) * 18}`)
    .join(" ");
  return (
    <svg width="80" height="24" viewBox="0 0 80 24" aria-hidden="true">
      <polyline fill="none" stroke={alert ? "var(--danger, #c62828)" : "var(--primary, #0b57d0)"}
        strokeWidth="2" points={pts} />
    </svg>
  );
}
