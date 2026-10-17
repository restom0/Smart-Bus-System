import { date } from "./format";
import type { TestSetSummary } from "./types";

/** Badge of a test set version: the current one, used ones (read-only) and unused valid ones. */
export function testSetState(set: TestSetSummary): { label: string; tone: string } {
  if (set.current) return { label: "Hiện hành", tone: "badge-ok" };
  if (set.evaluationCount > 0) return { label: "Đã dùng · chỉ đọc", tone: "badge-muted" };
  return { label: "Hợp lệ · chưa dùng", tone: "badge-info" };
}

export function testSetRange(set: TestSetSummary): string {
  return set.timeFrom ? `${date(set.timeFrom)} – ${date(set.timeTo)}` : "Không rõ thời gian";
}

export function testSetName(set: Pick<TestSetSummary, "code" | "version">): string {
  return `${set.code} · v${set.version}`;
}
