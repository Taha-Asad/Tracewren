import { Severity, type SeverityName } from "@/components/ui/Bits";
import { SheetRow } from "./SheetRow";
import styles from "./programs.module.css";

const name = (severity: string) => (severity[0] + severity.slice(1).toLowerCase()) as SeverityName;

/** How long the program has for a first reply and for a fix, by severity. */
export function ProgramLimits({ targets }: { targets: Array<{ severity: string; firstReplyHours: number; fixDays: number }> }) {
  return (
    <SheetRow title="What to expect">
      <table className={styles.limits}>
        <thead><tr><th scope="col">Severity</th><th scope="col">First reply</th><th scope="col">Fix</th></tr></thead>
        <tbody>
          {targets.map((t) => (
            <tr key={t.severity}><th scope="row"><Severity level={name(t.severity)} /></th><td>{t.firstReplyHours > 72 ? `${t.firstReplyHours / 24} days` : `${t.firstReplyHours} hours`}</td><td>{t.fixDays} days</td></tr>
          ))}
        </tbody>
      </table>
      <p className="u-sm u-soft">These targets are the same for every program. Rewards, if any, are set and paid by the program.</p>
    </SheetRow>
  );
}
