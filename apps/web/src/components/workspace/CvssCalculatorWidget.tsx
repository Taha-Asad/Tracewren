"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Severity, severityOf } from "@/components/ui/Bits";
import { METRIC_GROUPS, metricsFrom, QUESTIONS, scoreParts, standardWord, targetsFor, vectorOf, type Metrics } from "@/lib/cvss";
import styles from "./CvssCalculatorWidget.module.css";

export interface CvssCalculatorWidgetProps {
  /** Starting CVSS 3.1 base vector, e.g. the report's current one. Invalid or missing metrics use the defaults. */
  initialVector?: string | null;
  /** Called with the vector and the preview score whenever an answer changes. The server recalculates on save. */
  onVectorChange?: (vector: string, previewScore: number) => void;
  /** One column, for drawers. */
  compact?: boolean;
}

/** The standard's bands on a line from 0 to 10, with the score marked on it. */
function Scale({ score }: { score: number }) {
  return (
    <div className={styles.scale} aria-hidden="true">
      <div>{([["Low", 3.9], ["Medium", 3], ["High", 2], ["Critical", 1.1]] as const).map(([name, width]) => <i key={name} data-level={name} data-on={severityOf(score) === name ? "" : undefined} style={{ flexGrow: width }} />)}</div>
      <b style={{ left: `${score * 10}%` }} />
      <p><span>0</span><span>4.0</span><span>7.0</span><span>9.0</span><span>10</span></p>
    </div>
  );
}

function Breakdown({ metrics }: { metrics: Metrics }) {
  const p = scoreParts(metrics);
  const rows: Array<[string, string, string]> = [
    ["Exploitability", "From the four questions about what the attacker needs", p.exploitability.toFixed(1)],
    ["Impact", p.impact === 0 ? "Nothing is lost, so the score is 0" : "From what is read, changed or taken down", p.impact.toFixed(1)],
    ...(p.scopeFactor > 1 ? [["Scope", "Other systems are reached, so the sum is multiplied", `× ${p.scopeFactor}`] as [string, string, string]] : []),
    ["Base score", "Added, limited to 10, and rounded up to one decimal", p.score.toFixed(1)],
  ];
  return (
    <details className={styles.breakdown}>
      <summary>How this score is worked out</summary>
      <table><caption className="u-sr">Parts of the base score</caption><tbody>{rows.map(([name, why, value]) => <tr key={name}><th scope="row">{name}<small>{why}</small></th><td>{value}</td></tr>)}</tbody></table>
    </details>
  );
}

export function CvssCalculatorWidget({ initialVector, onVectorChange, compact }: CvssCalculatorWidgetProps) {
  const id = useId();
  const [metrics, setMetrics] = useState(() => metricsFrom(initialVector));
  const [copied, setCopied] = useState(false);
  const vector = vectorOf(metrics);
  const { score } = scoreParts(metrics);
  const targets = targetsFor(score);

  useEffect(() => {
    onVectorChange?.(vector, score);
  }, [vector, score, onVectorChange]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(vector);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className={`${styles.wrap} ${compact ? styles.compact : ""}`}>
      <div className={styles.groups}>
        {METRIC_GROUPS.map((group) => (
          <section key={group.name} aria-label={group.name}>
            <h2>{group.name} <span>{group.about}</span></h2>
            {QUESTIONS.filter((q) => group.keys.includes(q.key)).map((q) => (
              <fieldset key={q.key} className={styles.q}>
                <legend>{q.ask}<small>{q.name}</small></legend>
                <div className={styles.options}>
                  {q.options.map(([value, label]) => (
                    <label key={value}>
                      <input type="radio" name={`${id}-${q.key}`} value={value} checked={metrics[q.key] === value} onChange={() => setMetrics((m) => ({ ...m, [q.key]: value }))} />
                      <span>{label}<small>{standardWord(q.key, value)}</small></span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </section>
        ))}
      </div>
      <section className={styles.result} aria-label="Result">
        <div className={styles.score} role="status"><b>{score.toFixed(1)}</b>{score === 0 ? <strong>No impact</strong> : <Severity level={severityOf(score)} />}</div>
        <Scale score={score} />
        <div className={styles.vector}><span className="u-mono">{vector}</span><Button kind="quiet" icon={copied ? "check" : "copy"} onClick={() => void copy()}>{copied ? "Copied" : "Copy vector"}</Button></div>
        <dl className={styles.targets}><div><dt>First reply within</dt><dd>{targets.reply}</dd></div><div><dt>Fix within</dt><dd>{targets.fix}</dd></div></dl>
        <Breakdown metrics={metrics} />
      </section>
    </div>
  );
}
