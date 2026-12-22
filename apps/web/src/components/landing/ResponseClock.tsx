"use client";

import { useState, type CSSProperties } from "react";
import { Severity, type SeverityName } from "@/components/ui/Bits";
import styles from "./landing.module.css";

type Level = Exclude<SeverityName, "Unscored">;
/** Same values as apps/api/src/reports/sla-policy.ts (FR-5.4). One policy for every program. */
const TARGETS: Array<[Level, number, string, number]> = [["Critical", 2, "48 hours", 14], ["High", 3, "72 hours", 30], ["Medium", 7, "7 days", 90], ["Low", 14, "14 days", 180]];
/** Sample workspace, labelled as a sample on the page. */
const OPEN: Record<Level, number> = { Critical: 4, High: 8, Medium: 16, Low: 12 };
const TOTAL = Object.values(OPEN).reduce((a, b) => a + b, 0);

const point = (turn: number, r: number) => `${(Math.sin(turn * 2 * Math.PI) * r).toFixed(2)} ${(-Math.cos(turn * 2 * Math.PI) * r).toFixed(2)}`;
const SLICES = TARGETS.map(([level], i) => {
  const before = TARGETS.slice(0, i).reduce((sum, [l]) => sum + OPEN[l], 0) / TOTAL;
  const share = OPEN[level] / TOTAL;
  return { level, d: `M0 0L${point(before, 100)}A100 100 0 ${share > 0.5 ? 1 : 0} 1 ${point(before + share, 100)}Z` };
});

/** How many reports of each severity are open, and how long each kind may take. Pointing at one shows it in both. */
export function ResponseClock() {
  const [on, setOn] = useState<Level | null>(null);
  const hover = (level: Level) => ({ onPointerEnter: () => setOn(level), onPointerLeave: () => setOn(null) });
  return (
    <section className={`u-wrap ${styles.section}`}>
      <div className={styles.split}>
        <h2 style={{ fontSize: "var(--type-h1)" }}>Every report has a clock both sides can see.</h2>
        <p className="u-soft">The worse the problem, the shorter the time. The targets are the same for every program, and a missed one is written into the history.</p>
      </div>
      <div className={styles.clockGrid} data-on={on ?? undefined}>
        <figure className={styles.pie}>
          <figcaption><h3>What is open now</h3><p className="u-sm u-soft">Sample workspace with {TOTAL} open reports</p></figcaption>
          <svg viewBox="-106 -106 212 212" role="img" aria-label={`${TOTAL} open reports: ${TARGETS.map(([l]) => `${OPEN[l]} ${l}`).join(", ")}.`}>
            {SLICES.map(({ level, d }) => <path key={level} d={d} data-level={level} data-dim={on && on !== level ? "" : undefined} {...hover(level)}><title>{`${level}: ${OPEN[level]} of ${TOTAL}`}</title></path>)}
          </svg>
          <ul>
            {TARGETS.map(([level]) => (
              <li key={level} data-level={level} data-dim={on && on !== level ? "" : undefined} {...hover(level)}><i />{level}<b>{OPEN[level]}</b><span>{Math.round((OPEN[level] / TOTAL) * 100)}%</span></li>
            ))}
          </ul>
        </figure>
        <div className={styles.times}>
          <h3>How long each kind may take</h3>
          <div className={styles.clock}>
            <ol className={styles.axis} aria-hidden="true">
              {[0, 30, 60, 90, 120, 150, 180].map((d) => <li key={d} style={{ "--d": d } as CSSProperties}><span>{d ? d : "Day 0"}{d === 180 && " days"}</span></li>)}
            </ol>
            {TARGETS.map(([level, reply, words, fix]) => (
              <div key={level} className={styles.level} data-level={level} data-dim={on && on !== level ? "" : undefined} style={{ "--reply": reply, "--fix": fix } as CSSProperties} {...hover(level)}>
                <Severity level={level} />
                <div><p>First reply in <b>{words}</b>, fix in <b>{fix} days</b></p><span className={styles.bar}><i className={styles.reply} /><i className={styles.fix} /></span></div>
              </div>
            ))}
          </div>
          <p className={styles.key}><i data-part="reply" />Time to first reply<i data-part="fix" />Time to fix</p>
        </div>
      </div>
    </section>
  );
}
