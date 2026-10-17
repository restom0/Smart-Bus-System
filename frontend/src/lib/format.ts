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

export function clock(value: string | Date | null | undefined): string {
  return value ? TIME.format(new Date(value)) : "—";
}

function dateTimeParts(value: string): Record<string, string> {
  return Object.fromEntries(DATE_TIME.formatToParts(new Date(value)).map((part) => [part.type, part.value]));
}

/** "dd/MM/yyyy HH:mm" in Ho Chi Minh City time, whatever the browser locale. */
export function dateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const parts = dateTimeParts(value);
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

/** "dd/MM HH:mm" for narrow tables. */
export function shortDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const parts = dateTimeParts(value);
  return `${parts.day}/${parts.month} ${parts.hour}:${parts.minute}`;
}

export function date(value: string | null | undefined): string {
  return value ? DATE.format(new Date(value)) : "—";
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
