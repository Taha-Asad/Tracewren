import { Beetle } from "@/components/art/Beetle";
import { BeetleCheer } from "@/components/art/BeetleCheer";
import { RetestFailed } from "@/components/art/RetestFailed";
import { Severity, type SeverityName } from "@/components/ui/Bits";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import type { CSSProperties } from "react";
import { ClaimAddress } from "./ClaimAddress";
import { ProvenChart } from "./ProvenChart";
import styles from "./landing.module.css";

/** Same values as apps/api/src/reports/sla-policy.ts (FR-5.4). One policy for every program. */
const TARGETS: Array<[SeverityName, number, string, number]> = [["Critical", 2, "48 hours", 14], ["High", 3, "72 hours", 30], ["Medium", 7, "7 days", 90], ["Low", 14, "14 days", 180]];

export function ResponseClock() {
  return (
    <section className={`u-wrap ${styles.section}`}>
      <div className={styles.split}>
        <h2 style={{ fontSize: "var(--type-h1)" }}>Every report has a clock both sides can see.</h2>
        <p className="u-soft">Targets in days from the report. They are the same for every program, and a missed one is written into the history.</p>
      </div>
      <div className={styles.clock}>
        <ol className={styles.axis} aria-hidden="true">
          {[0, 30, 60, 90, 120, 150, 180].map((d) => <li key={d} style={{ "--d": d } as CSSProperties}><span>{d ? `${d} days` : "Report arrives"}</span></li>)}
        </ol>
        {TARGETS.map(([level, reply, words, fix]) => (
          <div key={level} className={styles.level} data-inside={fix > 100 ? "" : undefined} style={{ "--reply": reply, "--fix": fix } as CSSProperties}>
            <Severity level={level} />
            <div><i className={styles.fix} /><i className={styles.reply} /><p>Reply in {words}, fix in {fix} days</p></div>
          </div>
        ))}
      </div>
    </section>
  );
}

const KEY = "7B4E 912C FA82 19D4 53C0 A1E6 0F7D 2B96 C418 E05A 3D71 9F2E 6A8B D304 57CE 88B2".split(" ");
const CHAIN = [["Report 0241 arrived", "5d02 8e71"], ["Fix attempt 1 failed", "a19c 40b7"], ["Fix attempt 2 linked", "b7e4 1c08"], ["Verified by the researcher", "03fa d215"]];

export function CheckIt() {
  return (
    <section className={`${styles.section} ${styles.tinted}`}>
      <div className="u-wrap">
        <h2 style={{ fontSize: "var(--type-h1)", maxWidth: 800 }}>Three things you can check for yourself.</h2>
        <p className="u-lead u-soft" style={{ maxWidth: 640, marginTop: 14 }}>If a check ever fails, stop. You do not need our permission or our help to run it.</p>
        <div className={styles.checks}>
          <article className={styles.keyCheck}>
            <h3 style={{ fontSize: "var(--type-h2)" }}>Is this really their key?</h3>
            <p className="u-soft">A program shows its key here and on its own domain. A copy on two sites is hard to fake, so compare them before you send.</p>
            <div className={styles.keys}><small>On BugBountyTracker</small><code>{KEY.map((g) => <span key={g}>{g}</span>)}</code></div>
            <div className={styles.match} aria-hidden="true">{KEY.slice(0, 8).map((g) => <i key={g} />)}</div>
            <div className={styles.keys}><small>On northstar.example</small><code>{KEY.map((g) => <span key={g}>{g}</span>)}</code></div>
            <div className={styles.result}><Icon name="check" size={22} weight={2.4} />All 16 groups match. Safe to send.<BeetleCheer width={88} /></div>
          </article>
          <article className="on-deep">
            <h3>Has the record been changed?</h3>
            <p className="u-soft">Each entry carries the code of the one before it. Change one and every later code breaks. Anyone on the team can replay it.</p>
            <ol className={styles.chain}>{CHAIN.map(([what, code]) => <li key={what}>{what}<code>{code}</code></li>)}</ol>
          </article>
          <article className={styles.outcome}>
            <h3>Who says it is fixed?</h3>
            <p>Closed never just means closed. Every report ends by saying who tested it, or that nobody did.</p>
            <ul>
              <li><Icon name="check" weight={2.2} />Verified by the researcher</li>
              <li><Icon name="user" />Verified by the team</li>
              <li><Icon name="clock" />Closed, never retested</li>
            </ul>
          </article>
        </div>
      </div>
    </section>
  );
}

const ANSWERS = [
  ["Can BugBountyTracker read my report?", "No. It is encrypted in your browser for the program’s defenders. We store the sealed version, plus the system, kind, severity, status and dates."],
  ["Do I need an account to report?", "No. You can report as a guest. You choose a passphrase and save a small recovery file, and that file is how you get back to the report."],
  ["What if I lose my recovery file?", "We cannot recreate it, because we never had what is inside it. You can send a new report and mention the old number."],
  ["Does closed always mean fixed?", "No, and we say so. A report closes as verified only after a passing retest. If nobody retested it, it closes as unverified and stays marked that way."],
  ["Who decides the reward?", "The program does. BugBountyTracker does not set, hold or pay rewards."],
];

export function Questions() {
  return (
    <section className={`${styles.section} ${styles.sheet}`}>
      <div className={`u-wrap ${styles.questions}`}>
        <div>
          <h2 style={{ fontSize: "var(--type-h1)" }}>Questions people ask first</h2>
          <ButtonLink href="/learn" kind="plain" trail="arrow">See the full guide</ButtonLink>
        </div>
        <div>
          {ANSWERS.map(([q, a], i) => (
            <details key={q} open={i === 0} name="questions"><summary>{q}<Icon name="plus" /></summary><p>{a}</p></details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Quote() {
  return (
    <section className="on-deep">
      <figure className={`u-wrap ${styles.quote}`}>
        <blockquote className="u-hero" style={{ fontWeight: 600 }}>“Our first fix was wrong. We would have closed it that Friday and never known.”</blockquote>
        <figcaption><span>Engineering lead, 14-person payments team.<br />Illustrative quote for this demonstration.</span><RetestFailed width={350} /></figcaption>
      </figure>
    </section>
  );
}

export function ShippedProven() {
  return (
    <section className={`u-wrap ${styles.proven}`}>
      <div className={styles.provenWords}>
        <h2 style={{ fontSize: "var(--type-h1)" }}>Shipped is a claim.<br />Proven is a count.</h2>
        <p className="u-lead u-soft">A fix counts only after someone has tested it on the live system. The shaded gap is work you might have called finished.</p>
      </div>
      <ProvenChart />
      <p className="u-cap u-soft">Sample workspace, 12 weeks. Running totals.</p>
    </section>
  );
}

export function Invite() {
  return (
    <section className={styles.invite}>
      <div className={`u-wrap ${styles.inviteGrid}`}><ClaimAddress beetle={<Beetle width={148} />} /></div>
    </section>
  );
}
