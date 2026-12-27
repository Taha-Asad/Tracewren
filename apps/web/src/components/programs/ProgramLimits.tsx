import { Severity, type SeverityName } from "@/components/ui/Bits";
import styles from "./page.module.css";

const name = (severity: string) => (severity[0] + severity.slice(1).toLowerCase()) as SeverityName;

/** How long the program has for a first reply and for a fix, by severity. */
export function ProgramLimits({ targets }: { targets: Array<{ severity: string; firstReplyHours: number; fixDays: number }> }) {
  const longest = Math.max(1, ...targets.map((t) => t.fixDays));
  return (
    <section id="response-times">
      <h2>What to expect</h2>
      <table className={styles.limits}>
        <thead><tr><th scope="col">Severity</th><th scope="col">First reply</th><th scope="col">Fix</th></tr></thead>
        <tbody>
          {targets.map((t) => (
            <tr key={t.severity}><th scope="row"><Severity level={name(t.severity)} /></th><td>{t.firstReplyHours > 72 ? `${t.firstReplyHours / 24} days` : `${t.firstReplyHours} hours`}</td><td><span className={styles.fix}>{t.fixDays} days<span className={styles.length} style={{ width: `${(100 * t.fixDays) / longest}%`, background: `var(--c-sev${name(t.severity)})` }} aria-hidden="true" /></span></td></tr>
          ))}
        </tbody>
      </table>
      <p className="u-sm u-soft">These targets are the same for every program. Rewards, if any, are set and paid by the program.</p>
    </section>
  );
}
