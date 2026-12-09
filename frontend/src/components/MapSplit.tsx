import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";

import styles from "./MapSplit.module.css";

export type SheetSnap = "peek" | "half" | "full";

/** Side panel + map on desktop/tablet; full-screen map + draggable snap-point bottom sheet on mobile (Figma P0-1). */
/** tabletNarrow: Figma tablet 61-2062 (UC-03 2a) keeps a ~43% panel under the map instead of a full-width one. */
export function MapSplit({ panel, map, label, tabletNarrow = false }: {
  panel: ReactNode; map: ReactNode; label: string; tabletNarrow?: boolean;
}) {
  const [snap, setSnap] = useState<SheetSnap>("half");
  const panelRef = useRef<HTMLElement>(null);
  const handleRef = useRef<HTMLButtonElement>(null);
  const dragStartY = useRef<number | null>(null);

  const cycleSnap = () => setSnap((s) => (s === "half" ? "full" : s === "full" ? "peek" : "half"));
  const snapLabel = snap === "full" ? "Thu gọn" : snap === "peek" ? "Danh sách" : "Mở rộng";

  useEffect(() => {
    if (snap !== "full") return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSnap("half");
        handleRef.current?.focus();
        return;
      }
      if (event.key === "Tab" && panelRef.current) {
        const focusable = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [snap]);

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    dragStartY.current = event.clientY;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    if (dragStartY.current === null) return;
    const delta = event.clientY - dragStartY.current;
    dragStartY.current = null;
    if (Math.abs(delta) < 24) {
      cycleSnap();
      return;
    }
    if (delta < 0) {
      setSnap((s) => (s === "peek" ? "half" : "full"));
    } else {
      setSnap((s) => (s === "full" ? "half" : "peek"));
    }
  };

  return (
    <div className={`${styles.split}${tabletNarrow ? ` ${styles.tabletNarrow}` : ""}`}>
      <section ref={panelRef} className={`${styles.panel} ${styles[`snap_${snap}`]}`} aria-label={label} data-snap={snap}>
        <div className={styles.sheetBar}>
          <button
            ref={handleRef}
            type="button"
            className={styles.sheetHandleBtn}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onKeyDown={(event) => {
              if (event.key === "ArrowUp") {
                event.preventDefault();
                setSnap((s) => (s === "peek" ? "half" : "full"));
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                setSnap((s) => (s === "full" ? "half" : "peek"));
              } else if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                cycleSnap();
              }
            }}
            aria-label={`${snapLabel} bảng ${label.toLowerCase()}`}
            aria-expanded={snap === "full"}
          >
            <span className={styles.sheetGrip} aria-hidden="true" />
            <span className={styles.sheetAction}>{snapLabel}</span>
          </button>
        </div>
        <div className={styles.panelContent}>
          {panel}
        </div>
      </section>
      <div className={styles.map}>{map}</div>
    </div>
  );
}
