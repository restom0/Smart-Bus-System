import { useEffect, useState } from "react";

import { clock } from "./format";
import type { EstimateState } from "./types";

export const STALE_POSITION = "Dữ liệu xe chưa cập nhật";

/** Re-evaluate cached data even when polling fails or the tab has been suspended. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("online", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("online", update);
    };
  }, []);
  return now;
}

export function positionExpired(validUntil: string | null | undefined, now: number): boolean {
  const deadline = Date.parse(validUntil ?? "");
  return !Number.isFinite(deadline) || now > deadline;
}

/** Never reconstruct a date from HH:mm: a bus can cross midnight. */
export function currentEstimate(state: EstimateState, etaAt: string | null | undefined,
  validUntil: string | null | undefined, now: number, reason?: string | null) {
  const unavailable = (message: string) => ({
    state: "UNAVAILABLE" as const, minutes: null, eta: null, reason: message,
  });
  if (positionExpired(validUntil, now)) return unavailable(STALE_POSITION);
  const arrival = Date.parse(etaAt ?? "");
  if (state === "UNAVAILABLE" || !Number.isFinite(arrival)) {
    return unavailable(reason || "Chưa thể dự đoán");
  }
  const seconds = (arrival - now) / 1000;
  return {
    state: seconds < 60 ? "ARRIVING" as const : "MINUTES" as const,
    minutes: seconds < 60 ? null : Math.round(seconds / 60),
    eta: clock(new Date(arrival)).slice(0, 5),
    reason: null,
  };
}
