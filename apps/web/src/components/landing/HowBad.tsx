"use client";

import { useState } from "react";
import { Severity, severityOf } from "@/components/ui/Bits";
import { ButtonLink } from "@/components/ui/Button";
import { baseScore, metricsFrom, QUESTIONS, targetsFor, type Metric } from "@/lib/cvss";
import comic from "./comic/comic.module.css";
import { At, Beetle, Line, Sights } from "./comic/ink";
import styles from "./landing.module.css";

const ASKED: Metric[] = ["AV", "PR", "C", "I"];
const LEVELS = [["Critical", 9], ["High", 7], ["Medium", 4], ["Low", 0.1]] as const;

/** Four of the eight CVSS questions, answered live. The bug grows with the score and the deadline shrinks. */
export function HowBad() {
  const [metrics, setMetrics] = useState(() => metricsFrom("CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N"));
  const score = baseScore(metrics), level = severityOf(score), nothing = score === 0;
  return (
    <section className={`u-wrap ${styles.section}`}>
      <div className={styles.head}><h2>How bad is it? Try it.</h2><p className="u-lead u-soft">Four questions with plain answers. The worse it is, the sooner both sides expect a fix.</p></div>
      <div className={styles.bad}>
        <div className={styles.asks}>
          {QUESTIONS.filter((q) => ASKED.includes(q.key)).map((q) => (
            <fieldset key={q.key}>
              <legend>{q.ask}</legend>
              <div>
                {q.options.map(([value, label]) => (
                  <label key={value}><input type="radio" name={`bad-${q.key}`} value={value} checked={metrics[q.key] === value} onChange={() => setMetrics((m) => ({ ...m, [q.key]: value }))} /><span>{label}</span></label>
                ))}
              </div>
            </fieldset>
          ))}
          <p className="u-sm u-soft">The full version asks eight. This one assumes the other four: it works every time, needs nobody’s help, stays in one system and takes nothing down.</p>
          <ButtonLink href="/cvss" kind="plain" trail="arrow">Use all eight questions</ButtonLink>
        </div>
        <div className={styles.meter}>
          <svg viewBox="0 0 460 300" aria-hidden="true" focusable="false">
            <Line dim d="M0 270H460M30 270v-12M80 270v-20M130 270v-12M180 270v-20M230 270v-12M280 270v-20M330 270v-12M380 270v-20M430 270v-12" />
            <At x={230} y={146}><Sights r={112} /></At>
            <g className={styles.grow} style={{ transform: `translate(230px, 140px) scale(${(0.35 + score * 0.115).toFixed(2)})` }}><Beetle caught={nothing} /></g>
          </svg>
          <div className={styles.reading} aria-live="polite">
            <p className={comic.endTitle}><span className="u-sr">Score </span>{score.toFixed(1)}</p>
            {nothing ? <p>Nothing can be read or changed, so there is nothing to score.</p> : <p><strong>{level}</strong> First reply in {targetsFor(score).reply}, fix in {targetsFor(score).fix}.</p>}
          </div>
          <table>
            <caption className="u-sr">Time allowed for each severity</caption>
            <thead><tr><th scope="col">Severity</th><th scope="col">First reply</th><th scope="col">Fix</th></tr></thead>
            <tbody>{LEVELS.map(([name, from]) => { const t = targetsFor(from); return <tr key={name} data-here={(!nothing && name === level) || undefined}><th scope="row"><Severity level={name} /></th><td>{t.reply}</td><td>{t.fix}</td></tr>; })}</tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
