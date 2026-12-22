import type { CSSProperties } from "react";
import { Severity } from "@/components/ui/Bits";
import { targetsFor } from "@/lib/cvss";
import styles from "./landing.module.css";

const LEVELS = [["Critical", 9], ["High", 7], ["Medium", 4], ["Low", 0.1]] as const;

/** FR-5.4: the targets the product really uses, the same for every program. The bars are drawn to scale. */
export function ResponseTargets() {
  return (
    <section className={`u-wrap ${styles.section} ${styles.targets}`}>
      <div>
        <h2>Every report has a clock both sides can see.</h2>
        <p className="u-soft">The worse the problem, the shorter the time. The targets are the same for every program, and a missed one is written into the history.</p>
      </div>
      <table>
        <caption className="u-sr">Time allowed for each severity</caption>
        <thead><tr><th scope="col">Severity</th><th scope="col">First reply</th><th scope="col">Fix</th></tr></thead>
        <tbody>
          {LEVELS.map(([level, score]) => {
            const { reply, fix } = targetsFor(score);
            return <tr key={level}><th scope="row"><Severity level={level} /></th><td>{reply}</td><td><span>{fix}</span><i aria-hidden="true" style={{ "--days": Number.parseInt(fix, 10) } as CSSProperties} /></td></tr>;
          })}
        </tbody>
      </table>
    </section>
  );
}
