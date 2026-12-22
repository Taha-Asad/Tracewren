import { MiniTrack, Track, type TrackState } from "@/components/ui/Track";
import { Severity, type SeverityName } from "@/components/ui/Bits";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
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

const CHAIRS = [
  ["Before", "Read what is in scope and the promise not to pursue you for good-faith testing.", "Publish scope, safe harbor and your encryption key on one page."],
  ["Reporting", "Write it and send. It is sealed before it leaves your browser.", "Get an alert that says a report arrived, and nothing about what it says."],
  ["Fixing", "See which stage it is at. Answer questions in the same thread.", "Score it, link the commit, and record when it went live."],
  ["Proving", "Run your steps again and say what you saw.", "Close it as verified, or start the next attempt."],
];

export function BothChairs() {
  return (
    <section className={`u-wrap ${styles.section}`}>
      <table className={styles.chairs}>
        <caption><h2 style={{ fontSize: "var(--type-h1)" }}>The same report, from both chairs.</h2></caption>
        <thead><tr><td /><th scope="col">If you found something</th><th scope="col">If you run the program</th></tr></thead>
        <tbody>
          {CHAIRS.map(([when, hunter, team]) => (
            <tr key={when}><th scope="row">{when}</th><td data-side="If you found something:">{hunter}</td><td data-side="If you run the program:">{team}</td></tr>
          ))}
        </tbody>
      </table>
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
      <div>
        <h2 style={{ fontSize: "var(--type-h1)" }}>It tells you whose move it is.</h2>
        <p className="u-body u-soft">No charts to interpret. Reports are grouped by who has to act, and the next deadline is in the first sentence.</p>
        <ButtonLink href="/learn/teams" size="lg">See how teams work</ButtonLink>
        <span className="u-cap u-soft">Sample data</span>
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

const FACTS: Array<[string, string, string | null]> = [
  ["System", "api.northstar.example", null],
  ["Kind", "Access control", null],
  ["Severity", "6.5 Medium", null],
  ["Status", "Waiting on retest", null],
  ["Dates", "Reported 17 October, closes 2 November", null],
  ["Title", "Workspace export crosses the authorization boundary", "tOaT0lu3ioop9h8ONukwaZ0xNRWagL8sXRTu+QaRE3ISQJmPOlL6"],
  ["Report", "Changing workspace_id returns someone else’s exports.", "ZAWw3gpzlEvDTYgOSsNCH2GqmGg4MIMQZaJX3I0K3t7clItA8poh"],
  ["Proof", "evidence-request.txt", "vtgg/e6C4NsbRtY4N1QYBUsPVyuXrfXPF2IhEZ3aVkzJfKKWwSz5"],
  ["Messages", "“Both workspaces are mine.”", "SsFSG8IbdLgWig0Igsy1ANkeYx1S1V2rV66yDU3Z1pICuSScXpU+"],
];

export function WhatWeHold() {
  return (
    <section id="security" className={`${styles.section} ${styles.sheet}`}>
      <div className="u-wrap">
        <div className={styles.split}>
          <h2 style={{ fontSize: "var(--type-h1)" }}>What your team reads, and what we hold.</h2>
          <p className="u-soft">Five facts stay readable so the queue and the deadlines work. Everything a researcher writes is sealed.</p>
        </div>
        <div className={styles.views}>
          {["On your screen", "On our servers"].map((side, k) => (
            <div key={side} className={k ? "on-deep" : undefined}>
              <h3>{side}</h3>
              <dl>
                {FACTS.map(([name, value, sealed]) => (
                  <div key={name}>
                    <Icon name={sealed ? "lock" : "eye"} size={18} />
                    <dt>{name}</dt>
                    <dd data-sealed={k && sealed ? "" : undefined}>{k && sealed ? <><span className="u-sr">Sealed. We hold only ciphertext.</span><span aria-hidden="true">{sealed}</span></> : value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
