import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export type SeverityName = "Critical" | "High" | "Medium" | "Low" | "Unscored";
const LEVEL: Record<SeverityName, number> = { Critical: 4, High: 3, Medium: 2, Low: 1, Unscored: 0 };

export function severityOf(score?: number | null): SeverityName {
  if (score === undefined || score === null || !Number.isFinite(score) || score <= 0) return "Unscored";
  return score >= 9 ? "Critical" : score >= 7 ? "High" : score >= 4 ? "Medium" : "Low";
}

/** `suggested` marks a level that so far is only the researcher's own opinion. */
export function Severity({ level, score, suggested }: { level: SeverityName; score?: number | null; suggested?: boolean }) {
  return (
    <span className="u-sev" data-level={level}>
      <span className="u-sev-bars" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => <i key={i} data-on={i < LEVEL[level] ? "" : undefined} />)}
      </span>
      <span>{level !== "Unscored" && score ? <><b>{score.toFixed(1)}</b> </> : null}{level}{suggested && <small>Suggested</small>}</span>
    </span>
  );
}

const NOTE_ICON: Record<string, IconName> = { info: "info", bad: "warn", wait: "clock", ok: "check", lock: "lock" };

/** One message with its reason and, when there is one, the way out. Problems interrupt; the rest is polite. */
export function Note({ kind = "info", title, children, action }: { kind?: "info" | "bad" | "wait" | "ok" | "lock"; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="u-note" data-kind={kind} role={kind === "bad" ? "alert" : "status"}>
      <Icon name={NOTE_ICON[kind]} weight={1.9} />
      <div className="u-note-body"><strong>{title}</strong>{children}</div>
      {action}
    </div>
  );
}

export function Pairs({ rows }: { rows: Array<[ReactNode, ReactNode]> }) {
  return (
    <dl className="u-pairs">
      {rows.map(([k, v], i) => <div key={i}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
}

export type StatusKind = "good" | "wait" | "bad";

/** A state in words, with a small mark in front of it. */
export function Status({ kind, children }: { kind?: StatusKind; children: ReactNode }) {
  return <span className="u-status" data-kind={kind}>{children}</span>;
}

/** Quiet bars while something loads, with the reason for a screen reader. */
export function Loading({ children }: { children: ReactNode }) {
  return <div className="u-panel" role="status"><span className="u-sr">{children}</span><div className="u-skeleton" aria-hidden="true"><i /><i /><i /><i /></div></div>;
}

/** Empty, error and end states: a small diagram, the plain facts, and always a way forward. */
export function StatePanel({ art, title, children, more, actions, as: Heading = "h2" }: { art: ReactNode; title: ReactNode; children?: ReactNode; /** Anything longer than a sentence, below it. */ more?: ReactNode; actions?: ReactNode; as?: "h1" | "h2" }) {
  return (
    <section className="u-state u-enter">
      {art}
      <div className="u-state-words">
        <Heading style={{ fontSize: "var(--type-h2)" }}>{title}</Heading>
        {children && <p>{children}</p>}
        {more}
        {actions && <div className="u-state-actions">{actions}</div>}
      </div>
    </section>
  );
}
