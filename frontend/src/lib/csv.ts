import { FEATURES, LABEL, TEST_SET_COLUMNS } from "./catalog";

/** RFC 4180 style parser: quoted fields, doubled quotes, CRLF or LF line ends, empty lines skipped. */
export function parseCsv(text: string): string[][] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i++;
      row.push(field);
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export interface CheckItem {
  label: string;
  passed: boolean;
  detail?: string | null;
}

export interface TestSetCheck {
  rowCount: number;
  tripCount: number;
  routeCount: number;
  checks: CheckItem[];
  valid: boolean;
}

const finite = (value: string | undefined) => value !== undefined && value.trim() !== "" && Number.isFinite(Number(value));

/**
 * The FR-14 checks the server repeats when saving (TestSetParser), run in the browser so the Admin sees
 * problems before uploading. Overlap with training trips can only be checked by the server.
 */
export function checkTestSet(text: string): TestSetCheck {
  const rows = parseCsv(text);
  const header = (rows[0] ?? []).map((name) => name.trim());
  const data = rows.slice(1);
  const index = new Map(header.map((name, i) => [name, i]));
  const missing = TEST_SET_COLUMNS.filter((column) => !index.has(column));
  const value = (row: string[], column: string) => (row[index.get(column) ?? -1] ?? "").trim();

  let badRows = 0;
  let duplicates = 0;
  let labelProblem = 0;
  let labelMin = Infinity;
  let labelMax = -Infinity;
  const seen = new Set<string>();
  const trips = new Set<string>();
  const routes = new Set<string>();
  if (missing.length === 0) {
    for (const row of data) {
      const label = value(row, LABEL);
      const labelOk = finite(label) && Number(label) >= 0;
      if (!labelOk) labelProblem++;
      const fieldsOk = value(row, "trip_id") !== "" && FEATURES.every((feature) => finite(value(row, feature)));
      if (!fieldsOk) badRows++;
      if (!labelOk || !fieldsOk) continue;
      const key = TEST_SET_COLUMNS.map((column) => value(row, column)).join("|") + "|" + value(row, "observed_at");
      if (seen.has(key)) {
        duplicates++;
        continue;
      }
      seen.add(key);
      labelMin = Math.min(labelMin, Number(label));
      labelMax = Math.max(labelMax, Number(label));
      trips.add(value(row, "trip_id"));
      routes.add(value(row, "route_id"));
    }
  }

  const checks: CheckItem[] = [
    {
      label: `${data.length.toLocaleString("vi-VN")} mẫu, đạt tối thiểu 2 mẫu`,
      passed: data.length >= 2,
      detail: "Bộ test phải có ít nhất 2 mẫu",
    },
    {
      label: `Đủ ${FEATURES.length} cột đặc trưng, cột nhãn và trip_id`,
      passed: missing.length === 0,
      detail: `Thiếu cột: ${missing.join(", ")}`,
    },
    {
      label: `Nhãn ${LABEL} hữu hạn, không âm, có biến thiên`,
      passed: missing.length === 0 && labelProblem === 0 && labelMax > labelMin,
      detail: labelProblem > 0 ? `${labelProblem} dòng có nhãn thiếu, âm hoặc không phải số`
        : "Nhãn không có biến thiên nên không tính được R²",
    },
    {
      label: "Không thiếu trường bắt buộc, không trùng bản ghi",
      passed: missing.length === 0 && badRows === 0 && duplicates === 0,
      detail: [badRows > 0 ? `${badRows} dòng thiếu trường hoặc giá trị không phải số` : "",
        duplicates > 0 ? `${duplicates} bản ghi trùng` : ""].filter(Boolean).join("; ") || null,
    },
  ];
  return {
    rowCount: data.length,
    tripCount: trips.size,
    routeCount: routes.size,
    checks,
    valid: checks.every((check) => check.passed),
  };
}
