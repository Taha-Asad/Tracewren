"use client";

import { useState, type CSSProperties } from "react";
import { Severity, severityOf } from "@/components/ui/Bits";
import { ButtonLink } from "@/components/ui/Button";
import { baseScore, metricsFrom, QUESTIONS, targetsFor, type Metric } from "@/lib/cvss";
import { Beetle } from "./comic/ink";
import { Inked } from "./Inked";
import styles from "./bad.module.css";

const ASKED: Metric[] = ["AV", "PR", "C", "I"];
const LEVELS = [["Low", 0.1, "0.1 to 3.9"], ["Medium", 4, "4.0 to 6.9"], ["High", 7, "7.0 to 8.9"], ["Critical", 9, "9.0 to 10"]] as const;

/** Four of the eight CVSS questions, answered live. The bug crawls along the ruler to the score and grows on the way. */
export function HowBad() {
  const [metrics, setMetrics] = useState(() => metricsFrom("CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N"));
  const score = baseScore(metrics), level = severityOf(score), nothing = score === 0;
  return (
    <section className={styles.bad}>
      <Inked className="u-wrap">
        <div className={styles.head}><h2>How bad is it? Try it.</h2><p className="u-lead">Change an answer and watch the bug move. The further it gets, the less time there is to fix it.</p></div>
        <div className={styles.track} style={{ "--score": score } as CSSProperties}>
          <div className={styles.reading} aria-live="polite">
            <p className={styles.score}><span className="u-sr">Score </span>{score.toFixed(1)}</p>
            {nothing ? <p>Nothing can be read or changed, so there is nothing to score.</p> : <p><strong>{level}</strong> First reply in {targetsFor(score).reply}, fix in {targetsFor(score).fix}.</p>}
          </div>
          <div className={styles.ruler} aria-hidden="true">
            <div className={styles.bug}><svg key={score} viewBox="-100 -100 200 200" focusable="false"><g transform="rotate(90)"><Beetle caught={nothing} /></g></svg></div>
            <div className={styles.bar} />
            <p><span>0</span><span>4</span><span>7</span><span>9</span><span>10</span></p>
          </div>
        </div>
        <div className={styles.sheet}>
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
        </div>
        <p className={styles.columns} aria-hidden="true"><span>Severity</span><span>First reply</span><span>Fix</span></p>
        <ul className={styles.levels} aria-label="Time allowed for each severity">
          {LEVELS.map(([name, from, range]) => { const t = targetsFor(from); return (
            <li key={name} data-here={(!nothing && name === level) || undefined}>
              <p><Severity level={name} /><small>{range}</small></p>
              <dl><div><dt>First reply</dt><dd>{t.reply}</dd></div><div><dt>Fix</dt><dd>{t.fix}</dd></div></dl>
            </li>
          ); })}
        </ul>
        </div>
        <div className={styles.more}>
          <p>This short version assumes the other four answers: it works every time, needs nobody’s help, stays in one system and takes nothing down.</p>
          <ButtonLink href="/cvss" size="lg">Use all eight questions</ButtonLink>
        </div>
      </Inked>
    </section>
  );
}
