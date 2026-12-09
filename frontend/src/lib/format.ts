const TIME = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
  timeZone: "Asia/Ho_Chi_Minh",
});
const DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Ho_Chi_Minh",
});
const DATE = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: "Asia/Ho_Chi_Minh",
});

function validDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

export function clock(value: string | Date | null | undefined): string {
  const parsed = validDate(value);
  return parsed ? TIME.format(parsed) : "—";
}

function dateTimeParts(parsed: Date): Record<string, string> {
  return Object.fromEntries(DATE_TIME.formatToParts(parsed).map((part) => [part.type, part.value]));
}

/** "dd/MM/yyyy HH:mm" in Ho Chi Minh City time, whatever the browser locale. */
export function dateTime(value: string | null | undefined): string {
  const parsed = validDate(value);
  if (!parsed) return "—";
  const parts = dateTimeParts(parsed);
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

/** Figma tables: date on one line, "HH:mm:ss" under it. */
export function dateAndClock(value: string | null | undefined): [string, string] {
  const parsed = validDate(value);
  if (!parsed) return ["—", ""];
  const parts = dateTimeParts(parsed);
  return [`${parts.day}/${parts.month}`, clock(parsed)];
}

/** Counts grouped with a space, as in the Figma tables ("1 000"). */
export function count(value: number): string {
  return Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/** "dd/MM HH:mm" for narrow tables. */
export function shortDateTime(value: string | null | undefined): string {
  const parsed = validDate(value);
  if (!parsed) return "—";
  const parts = dateTimeParts(parsed);
  return `${parts.day}/${parts.month} ${parts.hour}:${parts.minute}`;
}

export function date(value: string | null | undefined): string {
  const parsed = validDate(value);
  return parsed ? DATE.format(parsed) : "—";
}

export function metric(value: number | null | undefined, digits = 2): string {
  return value === null || value === undefined || Number.isNaN(value) ? "—" : value.toFixed(digits);
}

export function money(value: number | null | undefined): string {
  return value === null || value === undefined ? "—" : `${value.toLocaleString("vi-VN")} đ`;
}

export function bytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(size / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

/** Minutes since midnight in Ho Chi Minh City, for "next departure" highlighting. */
export function minutesNowInVietnam(now = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(now);
  const [h, m] = parts.split(":").map(Number);
  return h * 60 + m;
}

export function hhmmToMinutes(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

/** Relative age text for live vehicle positions (Figma P1-6 / BR-04). */
export function relativeAge(observedAt: string | null | undefined, nowMs: number): string {
  if (!observedAt) return "—";
  const ts = Date.parse(observedAt);
  if (!Number.isFinite(ts)) return "—";
  const seconds = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (seconds < 5) return "vừa cập nhật";
  if (seconds < 60) return `${seconds} giây trước`;
  const minutes = Math.floor(seconds / 60);
  const rem = seconds % 60;
  if (minutes < 60) return rem > 0 ? `${minutes} phút ${rem} giây trước` : `${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  return `${hours} giờ trước`;
}

/** Formats vehicle ETA pill for map display: never "0 phút" (BR-05) and never "± N" (BR-09). */
export function formatMapEtaPill(state?: "MINUTES" | "ARRIVING" | "UNAVAILABLE", minutes?: number | null): string | null {
  if (state === "ARRIVING") return "Xe sắp đến";
  if (state === "MINUTES" && minutes != null) {
    return minutes <= 0 ? "Xe sắp đến" : `${Math.round(minutes)} phút`;
  }
  return null;
}

/** One char in, one char out: lower case without Vietnamese accents, so indexes match the original text. */
function foldChar(char: string): string {
  const folded = char.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
  return folded.length === 1 ? folded : char.toLowerCase();
}

/** Splits text around the first accent-insensitive match of query (Figma highlights it in search results). */
export function splitMatch(text: string, query: string): [string, string, string] | null {
  const needle = Array.from(query.trim()).map(foldChar).join("").replace(/\s+/g, " ");
  if (!needle) return null;
  const chars = Array.from(text);
  const index = chars.map(foldChar).join("").indexOf(needle);
  if (index < 0) return null;
  const end = index + Array.from(needle).length;
  return [chars.slice(0, index).join(""), chars.slice(index, end).join(""), chars.slice(end).join("")];
}
