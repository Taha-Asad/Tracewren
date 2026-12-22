"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { severityOf } from "@/components/ui/Bits";
import { baseScore, metricsFrom, QUESTIONS, targetsFor, vectorOf } from "@/lib/cvss";
import styles from "./CvssCalculatorWidget.module.css";

export interface CvssCalculatorWidgetProps {
  /** Starting CVSS 3.1 base vector, e.g. the report's current one. Invalid or missing metrics use the defaults. */
  initialVector?: string | null;
  /** Called with the vector and the preview score whenever an answer changes. The server recalculates on save. */
  onVectorChange?: (vector: string, previewScore: number) => void;
  /** One column, for drawers. */
  compact?: boolean;
}

export function CvssCalculatorWidget({ initialVector, onVectorChange, compact }: CvssCalculatorWidgetProps) {
  const id = useId();
  const [metrics, setMetrics] = useState(() => metricsFrom(initialVector));
  const [copied, setCopied] = useState(false);
  const vector = vectorOf(metrics);
  const score = baseScore(metrics);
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
      <div className={styles.questions}>
        {QUESTIONS.map((q) => (
          <fieldset key={q.key} className={styles.q}>
            <legend>{q.ask}</legend>
            <div className={styles.options}>
              {q.options.map(([value, label]) => (
                <label key={value}>
                  <input type="radio" name={`${id}-${q.key}`} value={value} checked={metrics[q.key] === value} onChange={() => setMetrics((m) => ({ ...m, [q.key]: value }))} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      <section className={`on-deep ${styles.result}`} aria-live="polite">
        <div><span className={styles.score}>{score.toFixed(1)}</span> <strong>{score === 0 ? "No impact" : severityOf(score)}</strong></div>
        <div className={styles.meter} aria-hidden><i style={{ transform: `scaleX(${score / 10})` }} /></div>
        <p className="u-sm">Reply within {targets.reply}. Fix within {targets.fix}.</p>
        <p className={`u-mono ${styles.vector}`}>{vector}</p>
        <div><Button kind="deep" icon={copied ? "check" : "copy"} onClick={() => void copy()}>{copied ? "Copied" : "Copy vector"}</Button></div>
      </section>
    </div>
  );
}
