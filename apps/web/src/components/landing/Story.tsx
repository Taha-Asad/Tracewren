import { Track } from "@/components/ui/Track";
import { ButtonLink } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { SealedView } from "./SealedView";
import styles from "./landing.module.css";

export function LoopBand() {
  return (
    <section className={`on-deep ${styles.loop}`}>
      <div className="u-wrap">
        <div className={styles.split}>
          <h2>A failed fix goes back. It never gets closed over.</h2>
          <p className="u-soft">An example: the first fix shipped, the researcher tried again, and it still leaked. The line turns back, and the record keeps both attempts.</p>
        </div>
        <Track at={4} loops={1} end="verified" notes={["17 October", "Scored the same day", "v0.8.4, then v0.8.5", "Two retests", "By the researcher"]} />
      </div>
    </section>
  );
}

type Side = "researcher" | "team";
/** Who acts first, what they do, what changes hands, and what the other side does with it. */
const HANDOVERS: Array<{ from: Side; researcher: string; item: string; icon: IconName; team: string }> = [
  { from: "team", team: "Publish what may be tested, and your key.", item: "Rules and key", icon: "file", researcher: "Read the rules before you touch anything." },
  { from: "researcher", researcher: "Write down what you found and send it.", item: "Sealed report", icon: "lock", team: "Open it with your own key. Score it." },
  { from: "team", team: "Fix it, link the commit, and say when it went live.", item: "Fix is live", icon: "commit", researcher: "Run your steps again on the live system." },
  { from: "researcher", researcher: "Say what you saw.", item: "Test result", icon: "check", team: "Close it as verified, or try another fix." },
];

export function Handovers() {
  return (
    <section className={`u-wrap ${styles.section}`}>
      <div className={styles.handHead}>
        <h2>One report changes hands four times.</h2>
        <p className="u-lead u-soft">You always know what to do next, because the other side has just handed it to you.</p>
      </div>
      <div className={styles.hands}>
        <div className={styles.handTop} aria-hidden="true"><h3>Researcher</h3><span /><h3>Security team</h3></div>
        <ol>
          {HANDOVERS.map((h) => {
            const first = h.from === "researcher" ? h.researcher : h.team;
            const then = h.from === "researcher" ? h.team : h.researcher;
            return (
              <li key={h.item} data-from={h.from}>
                <p><span className={styles.who}>{h.from === "researcher" ? "Researcher" : "Security team"}</span>{first}</p>
                <div className={styles.pass}><strong><Icon name={h.icon} size={18} />{h.item}</strong></div>
                <p><span className={styles.who}>{h.from === "researcher" ? "Security team" : "Researcher"}</span>{then}</p>
              </li>
            );
          })}
        </ol>
      </div>
      <div className={`u-row ${styles.guides}`}><ButtonLink href="/learn" kind="quiet">Guide for researchers</ButtonLink><ButtonLink href="/learn/teams" kind="quiet">Guide for teams</ButtonLink></div>
    </section>
  );
}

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
