import type { ReactNode } from "react";

import styles from "./MapSplit.module.css";

/** Side panel + map, as in every bus user frame; the map moves above the panel on narrow screens. */
export function MapSplit({ panel, map, label }: { panel: ReactNode; map: ReactNode; label: string }) {
  return (
    <div className={styles.split}>
      <section className={styles.panel} aria-label={label}>
        {panel}
      </section>
      <div className={styles.map}>{map}</div>
    </div>
  );
}
