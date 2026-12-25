import { SealedView } from "./SealedView";
import styles from "./landing.module.css";

const SEEN: Array<[string, string]> = [
  ["Which system it is about", "api.northstar.example"],
  ["What kind of problem", "Access control"],
  ["How serious it is", "6.5 Medium"],
  ["Where it has got to", "Waiting on retest"],
  ["The dates", "Reported 17 October"],
];

export function WhatWeHold() {
  return (
    <section id="security" className={styles.sheet}>
      <div className={`u-wrap ${styles.section} ${styles.hold}`}>
        <div className={styles.holdWords}>
          <h2>We store the report. We can’t read it.</h2>
          <p className="u-lead u-soft">It is locked in the researcher’s browser and opens only with your team’s key. Switch sides to see the same example from ours.</p>
          <h3>The five things we can see</h3>
          <p className="u-soft">We need these to sort your queue and warn you before a deadline.</p>
          <dl>{SEEN.map(([what, value]) => <div key={what}><dt>{what}</dt><dd>{value}</dd></div>)}</dl>
        </div>
        <SealedView />
      </div>
    </section>
  );
}
