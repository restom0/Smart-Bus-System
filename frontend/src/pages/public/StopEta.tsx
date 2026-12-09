import { SourceChip } from "../../components/ui";
import type { currentEstimate } from "../../lib/live";
import styles from "./public.module.css";

/** ETA column of the Figma UC-02/UC-03 cards: big minutes with ±, arrival time (+ "Dự đoán" chip), or a status pill. */
export function StopEta({ estimate, plusMinus, chip = false }: {
  estimate: ReturnType<typeof currentEstimate>;
  plusMinus?: number | null;
  chip?: boolean;
}) {
  if (estimate.state === "ARRIVING") return <span className={`badge badge-best ${styles.stopPill}`}>Xe sắp đến</span>;
  if (estimate.state === "UNAVAILABLE" || estimate.minutes === null) {
    const stale = estimate.reason === "Dữ liệu xe chưa cập nhật";
    return (
      <span className={`badge ${stale ? "badge-warn" : "badge-muted"} ${styles.stopPill}`} title={estimate.reason ?? undefined}>
        {stale ? "Dữ liệu xe chưa cập nhật" : "Chưa thể dự đoán"}
      </span>
    );
  }
  const spread = plusMinus != null && plusMinus >= 1 ? Math.round(plusMinus) : null;
  return (
    <span className={styles.stopEta}>
      <span className={styles.stopEtaMain}>
        <b>{estimate.minutes}</b>
        <span>{spread != null ? `± ${spread} ` : ""}phút</span>
      </span>
      {estimate.eta && (
        <span className={styles.stopEtaTime}>
          {estimate.eta}
          {chip && <SourceChip kind="prediction" />}
        </span>
      )}
    </span>
  );
}
