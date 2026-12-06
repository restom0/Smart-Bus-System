import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { ApiError } from "../lib/api";
import type { PositionSource } from "../lib/types";
import { Icon, type IconName } from "./Icon";

export function Spinner({ label = "Đang tải" }: { label?: string }) {
  return (
    <div role="status" className="row muted" style={{ padding: 16 }}>
      <span className="spinner" aria-hidden="true" />
      {label}
    </div>
  );
}

/** Shared skeleton placeholder (shimmer turns off under prefers-reduced-motion). */
export function Skeleton({ lines = 3, height = 16 }: { lines?: number; height?: number }) {
  return (
    <div className="stack" style={{ gap: 10, padding: "8px 0" }} role="status" aria-label="Đang tải dữ liệu">
      {Array.from({ length: lines }).map((_, i) => (
        <div
          key={i}
          className="skeleton-line"
          style={{ height, width: i === lines - 1 ? "68%" : "100%" }}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

/** Sets document.title per route for accessibility and browser history (A8). */
export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} — Smart Bus App` : "Smart Bus App";
  }, [title]);
}

export function EmptyState({ icon = "search", title, children }: { icon?: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon name={icon} size={24} />
      </span>
      <strong style={{ color: "var(--ink)", fontSize: 16 }}>{title}</strong>
      {children && <span style={{ fontSize: 14 }}>{children}</span>}
    </div>
  );
}

export function Alert({ tone, title, children, icon }: {
  tone: "ok" | "warn" | "bad" | "info";
  title?: string;
  children?: ReactNode;
  icon?: IconName;
}) {
  const defaultIcon: IconName = tone === "ok" ? "check" : tone === "info" ? "info" : "warning";
  return (
    <div className={`alert alert-${tone}`} role={tone === "bad" ? "alert" : "status"}>
      <Icon name={icon ?? defaultIcon} size={20} />
      <div>
        {title && <strong>{title}</strong>}
        {children}
      </div>
    </div>
  );
}

export function ErrorAlert({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (!error) return null;
  const message = error instanceof ApiError ? error.message : "Không kết nối được máy chủ";
  return (
    <Alert tone="bad" title={message}>
      {error instanceof ApiError && error.errors.length > 0 && (
        <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
          {error.errors.map((issue, i) => (
            <li key={i}>{issue.message}</li>
          ))}
        </ul>
      )}
      {onRetry && (
        <div style={{ marginTop: 8 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>Thử lại</button>
        </div>
      )}
    </Alert>
  );
}

export function RouteBadge({ code, small }: { code: string; small?: boolean }) {
  return <span className={`route-badge${small ? " sm" : ""}`}>{code}</span>;
}

export function PositionSourceBadge({ source }: { source: PositionSource | undefined }) {
  const label = source === "SIMULATED" ? "Dữ liệu mô phỏng"
    : source === "REPLAY" ? "Dữ liệu phát lại"
    : source === "LIVE" ? "GPS trực tiếp" : "Chưa xác minh nguồn";
  return <span className={`badge ${source === "LIVE" ? "badge-muted" : "badge-warn"}`}>{label}</span>;
}

/** Minutes, "Xe sắp đến" or "Chưa thể dự đoán" (BR-03, BR-05, BR-06, BR-09). */
export function Estimate({ state, minutes, plusMinusMinutes, eta, compact }: {
  state: "MINUTES" | "ARRIVING" | "UNAVAILABLE";
  minutes: number | null;
  plusMinusMinutes?: number | null;
  eta: string | null;
  compact?: boolean;
}) {
  if (state === "ARRIVING") {
    return <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      <span className="badge badge-best" style={{ height: compact ? 26 : 30 }}>Xe sắp đến</span>
      {eta && <span className="mono muted" style={{ fontSize: 12 }}>Đến {eta}</span>}
    </span>;
  }
  if (state === "UNAVAILABLE" || minutes === null) {
    return <span className="badge badge-muted">Chưa thể dự đoán</span>;
  }
  const spread = plusMinusMinutes != null && plusMinusMinutes >= 1 ? ` ± ${Math.round(plusMinusMinutes)}` : "";
  return (
    <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      <span className="minutes">
        <b>{minutes}{spread}</b>
        <span>phút</span>
      </span>
      {eta && <span className="mono muted" style={{ fontSize: 12 }}>Đến {eta}</span>}
    </span>
  );
}

/** Long values behind an (i) button, as in the design for feature lists. */
export function InfoPopover({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <span ref={ref} style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: 8 }}>
      {label}
      <button type="button" className="info-button" aria-expanded={open} aria-controls={id}
        aria-label={`Xem ${title.toLowerCase()}`} onClick={() => setOpen(!open)}>
        i
      </button>
      {open && (
        <div id={id} role="dialog" aria-label={title} className="popover">
          <div className="spread">
            <strong style={{ fontSize: 14 }}>{title}</strong>
            <button type="button" className="btn btn-ghost btn-sm" aria-label="Đóng" onClick={() => setOpen(false)}>
              <Icon name="cross" size={16} />
            </button>
          </div>
          {children}
        </div>
      )}
    </span>
  );
}

/** Modal with the warning mark of the design for destructive confirmations (UC-04 3a, UC-08). */
export function Dialog({ title, subtitle, danger, wide, children, onClose }: {
  title: string;
  subtitle?: ReactNode;
  danger?: boolean;
  wide?: boolean;
  children: ReactNode;
  onClose: () => void;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeRef.current();
        return;
      }
      if (event.key === "Tab" && ref.current) {
        const focusable = Array.from(
          ref.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      previous?.focus?.();
    };
  }, []);
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} className={`dialog${wide ? " dialog-wide" : ""}`} role="dialog" aria-modal="true"
        aria-labelledby={id}>
        <div className="row" style={{ alignItems: "flex-start", flexWrap: "nowrap", gap: 14 }}>
          {danger && <span className="dialog-icon"><Icon name="warning" size={22} /></span>}
          <div className="stack" style={{ gap: 4 }}>
            <h2 id={id} className="section-title" style={{ fontSize: 18 }}>{title}</h2>
            {subtitle && <div className="muted" style={{ fontSize: 14 }}>{subtitle}</div>}
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

export type StatusChipVariant =
  | "active"
  | "inactive"
  | "serving"
  | "best"
  | "valid"
  | "error"
  | "pending"
  | "warning";

/** Shared status chip: always renders colour + icon + text (never colour alone, A0). */
export function StatusChip({ variant, label }: { variant: StatusChipVariant; label?: string }) {
  const map: Record<StatusChipVariant, { cls: string; icon: IconName; text: string }> = {
    active: { cls: "badge-ok", icon: "check", text: "Đang dùng" },
    inactive: { cls: "badge-muted", icon: "cross", text: "Ngừng sử dụng" },
    serving: { cls: "badge-ok", icon: "check", text: "Đang phục vụ" },
    best: { cls: "badge-best", icon: "check", text: "Tốt nhất" },
    valid: { cls: "badge-ok", icon: "check", text: "Hợp lệ" },
    error: { cls: "badge-bad", icon: "warning", text: "Lỗi" },
    pending: { cls: "badge-info", icon: "clock", text: "Đang chờ" },
    warning: { cls: "badge-warn", icon: "warning", text: "Cảnh báo" },
  };
  const cfg = map[variant];
  return (
    <span className={`badge ${cfg.cls}`}>
      <Icon name={cfg.icon} size={12} strokeWidth={2.5} />
      {label ?? cfg.text}
    </span>
  );
}

export function StatusBadge({ active }: { active: boolean }) {
  return <StatusChip variant={active ? "active" : "inactive"} label={active ? "Đang hoạt động" : "Ngừng sử dụng"} />;
}

/** BR-08: One shared source chip with exact Figma labels ("Dự đoán", "Lịch chạy", "ETA nguồn ngoài"). */
export function SourceChip({ kind, label }: { kind: "prediction" | "schedule" | "external"; label?: string }) {
  const map = {
    prediction: { cls: "badge-info", text: "Dự đoán" },
    schedule: { cls: "badge-muted", text: "Lịch chạy" },
    external: { cls: "badge-external", text: "ETA nguồn ngoài" },
  }[kind];
  return <span className={`badge ${map.cls}`}>{label ?? map.text}</span>;
}

export function SearchField({ value, onChange, placeholder, label }: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
}) {
  return (
    <label className="search-box">
      <Icon name="search" color="var(--muted)" />
      <span className="sr-only">{label}</span>
      <input type="search" value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export function Checks({ items }: { items: { label: string; passed: boolean; detail?: string | null }[] }) {
  return (
    <ul className="check-list">
      {items.map((item) => (
        <li key={item.label} className={item.passed ? undefined : "is-bad"}>
          <Icon name={item.passed ? "check" : "cross"} color={item.passed ? "var(--success)" : "var(--danger)"} strokeWidth={2.4} />
          <span>
            {item.label}
            {!item.passed && item.detail && (
              <span style={{ display: "block", fontWeight: 500 }}>{item.detail}</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Table on wide containers, cards below 900px (same switch as the Figma frames). */
export function DataView<T>({ rows, columns, card, rowKey, rowClass, empty, compact, caption }: {
  rows: T[];
  columns: {
    header: ReactNode;
    cell: (row: T) => ReactNode;
    width?: string;
    align?: "right";
    ariaSort?: "ascending" | "descending" | "none";
  }[];
  card: (row: T) => ReactNode;
  rowKey: (row: T) => string | number;
  rowClass?: (row: T) => string | undefined;
  empty?: ReactNode;
  /** Keep the table down to 560px wide containers (few, short columns). */
  compact?: boolean;
  caption?: string;
}) {
  if (rows.length === 0) return <>{empty ?? <EmptyState title="Chưa có dữ liệu" />}</>;
  return (
    <div className={`data-view${compact ? " compact" : ""}`}>
      <table className="table">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((column, i) => (
              <th
                key={i}
                scope="col"
                aria-sort={column.ariaSort}
                style={{ width: column.width, textAlign: column.align ?? "left" }}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className={rowClass?.(row)}>
              {columns.map((column, i) => (
                <td key={i} style={{ textAlign: column.align ?? "left" }}>{column.cell(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="card-list">
        {rows.map((row) => (
          <div key={rowKey(row)} className="card card-tight">{card(row)}</div>
        ))}
      </div>
    </div>
  );
}

export function KeyValues({ items }: { items: { label: string; value: ReactNode; mono?: boolean }[] }) {
  return (
    <dl className="kv" style={{ margin: 0 }}>
      {items.map((item) => (
        <div key={item.label} style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
          <dt>{item.label}</dt>
          <dd style={item.mono === false ? { fontFamily: "var(--font)" } : undefined}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
