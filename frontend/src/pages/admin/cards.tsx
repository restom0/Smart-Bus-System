import type { ReactNode } from "react";
import { Link } from "react-router";

import css from "../console.module.css";

/** Figma tablet/mobile list card: two label/value columns and a full-width action button. */
export function CardFacts({ facts }: { facts: [string, ReactNode][] }) {
  return (
    <dl className={css.cardFacts}>
      {facts.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd className="mono">{value}</dd></div>
      ))}
    </dl>
  );
}

export function CardAction({ to, active = true, label }: { to: string; active?: boolean; label?: string }) {
  return (
    <Link to={to} className={`btn btn-secondary btn-block ${css.cardAction}`}>
      {label ?? (active ? "Sửa" : "Xem")}
    </Link>
  );
}
