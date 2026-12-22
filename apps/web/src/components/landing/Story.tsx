import { MiniTrack, Track, type TrackState } from "@/components/ui/Track";
import { Severity, type SeverityName } from "@/components/ui/Bits";
import { ButtonLink } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Email } from "@/components/art/Email";
import { KeyHolders } from "@/components/art/KeyHolders";
import { SealedView } from "./SealedView";
import styles from "./landing.module.css";

export function LoopBand() {
  return (
    <section className={`on-deep ${styles.section}`}>
      <div className="u-wrap">
        <div className={styles.split}>
          <h2 style={{ fontSize: "var(--type-h1)" }}>A failed fix goes back.<br />It never gets closed over.</h2>
          <p className="u-soft">This is one report. The first fix shipped, the researcher tried again, and it still leaked. The line turns back, and the record keeps both attempts.</p>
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
  { from: "team", team: "Fix it and say when the fix went live.", item: "Fix is live", icon: "commit", researcher: "Run your steps again on the live system." },
  { from: "researcher", researcher: "Say what you saw.", item: "Test result", icon: "check", team: "Close it as verified, or try another fix." },
];

export function BothChairs() {
  return (
    <section className={`u-wrap ${styles.section}`}>
      <div className={styles.handHead}>
        <h2 style={{ fontSize: "var(--type-h1)" }}>One report changes hands four times.</h2>
        <p className="u-lead u-soft">You always know what to do next, because the other side has just handed it to you.</p>
      </div>
      <div className={styles.hands}>
        <div className={styles.handSide} data-side="researcher"><Email width={150} /><h3>You found a problem</h3></div>
        <div className={styles.handSide} data-side="team"><KeyHolders width={150} /><h3>You run the program</h3></div>
        <ol>
          {HANDOVERS.map((h) => {
            const other: Side = h.from === "team" ? "researcher" : "team";
            return (
              <li key={h.item} data-from={h.from}>
                <p data-side={h.from}><span>{h.from === "team" ? "Program" : "Researcher"}</span>{h[h.from]}</p>
                <div className={styles.pass}><strong><Icon name={h.icon} size={18} />{h.item}</strong></div>
                <p data-side={other}><span>{other === "team" ? "Program" : "Researcher"}</span>{h[other]}</p>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

type Row = [string, string, string, SeverityName, number | null, TrackState, string, string];
const YOURS: Row[] = [
  ["0246", "Password reset link stays valid after use", "app.northstar.example", "Unscored", null, { at: 0 }, "Reply due in 46 h", "Claim and read"],
  ["0239", "SQL injection in invoice search", "app.northstar.example", "Critical", 9.8, { at: 1 }, "Fix due tomorrow", "Link a fix"],
  ["0230", "Stored script in document comments", "docs.northstar.example", "Medium", 6.1, { at: 2, loops: 1 }, "Fix due in 38 d", "Confirm deployment"],
];
const THEIRS: Row[] = [["0241", "Workspace export crosses the authorization boundary", "api.northstar.example", "Medium", 6.5, { at: 3 }, "Retest closes in 12 d", "Alex is retesting"]];

function Rows({ rows }: { rows: Row[] }) {
  return rows.map(([id, title, asset, level, score, track, due, next], i) => (
    <div className={styles.queueRow} key={id}>
      <span className="u-mono">{id}</span>
      <span><b>{title}</b><small>{asset}</small></span>
      <Severity level={level} score={score} />
      <MiniTrack {...track} />
      <span className={i === 1 ? styles.late : undefined}>{due}</span>
      <span className={rows === YOURS ? styles.fake : undefined}>{next}</span>
    </div>
  ));
}

export function WhoseMove() {
  return (
    <section className={styles.product}>
      <div className={styles.productWords}>
        <h2 style={{ fontSize: "var(--type-h1)" }}>It tells you whose move it is.</h2>
        <div>
          <p className="u-lead u-soft">Reports are grouped by who has to act, and the next deadline is in the first sentence.</p>
          <div className="u-row"><ButtonLink href="/learn/teams" size="lg">See how teams work</ButtonLink><span className="u-sm u-soft">The reports below are sample data.</span></div>
        </div>
      </div>
      <div className={styles.window} aria-hidden="true">
        <h3>Three reports need you today.</h3>
        <h4>Your move <span>Nothing happens on these until your team acts</span></h4>
        <Rows rows={YOURS} />
        <h4>Waiting on the researcher <span>We tell you when they answer</span></h4>
        <Rows rows={THEIRS} />
      </div>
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
    <section id="security" className={`${styles.section} ${styles.sheet}`}>
      <div className={`u-wrap ${styles.hold}`}>
        <div className={styles.holdWords}>
          <h2 style={{ fontSize: "var(--type-h1)" }}>We store the report. We can’t read it.</h2>
          <p className="u-lead u-soft">It is locked in the researcher’s browser and opens only with your team’s key. Switch sides to see the same report from ours.</p>
          <div className={styles.seen}>
            <h3>The five things we can see</h3>
            <p className="u-body u-soft">We need these to sort your queue and warn you before a deadline.</p>
            <ul>{SEEN.map(([what, value]) => <li key={what}>{what}<b>{value}</b></li>)}</ul>
          </div>
        </div>
        <SealedView />
      </div>
    </section>
  );
}
