import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Status } from "@/components/ui/Bits";
import { BRAND } from "@/lib/brand";
import { ClaimAddress } from "./ClaimAddress";
import { At, Beetle, Jar, Line, Wren } from "./comic/ink";
import styles from "./landing.module.css";

const KEY = "7B4E 912C FA82 19D4 53C0 A1E6 0F7D 2B96 C418 E05A 3D71 9F2E 6A8B D304 57CE 88B2".split(" ");
const CHAIN = [["Report arrived", "5d02 8e71"], ["Retest failed", "a19c 40b7"], ["Second fix linked", "b7e4 1c08"], ["Verified by the researcher", "03fa d215"]];

const KeyCard = ({ where }: { where: string }) => <div className={styles.key}><small>{where}</small><code>{KEY.map((g) => <span key={g}>{g}</span>)}</code></div>;

export function CheckIt() {
  return (
    <section className={`u-wrap ${styles.section}`}>
      <div className={styles.head}><h2>Three things you can check for yourself.</h2><p className="u-lead u-soft">You do not need our permission or our help to run them. If a check ever fails, stop.</p></div>
      <div className={styles.checks}>
        <article>
          <div><h3>Is this really their key?</h3><p className="u-soft">A program shows its key here and on its own domain. A copy on two sites is hard to fake, so compare them before you send.</p></div>
          <div className={styles.keys}><KeyCard where={`On ${BRAND}`} /><KeyCard where="On northstar.example" /><p className={styles.match}><Icon name="check" size={18} />All 16 groups match, so it is safe to send.</p></div>
        </article>
        <article>
          <div><h3>Has the record been changed?</h3><p className="u-soft">Each entry carries the code of the one before it. Change one and every later code breaks. Anyone on the team can replay it.</p></div>
          <ol className={styles.chain}>{CHAIN.map(([what, code]) => <li key={what}><span>{what}</span><code>{code}</code></li>)}</ol>
        </article>
        <article>
          <div><h3>Who says it is fixed?</h3><p className="u-soft">Closed never just means closed. Every report ends by saying who tested it, or that nobody did.</p></div>
          <ul className={styles.ends}><li><Status kind="good">Verified by the researcher</Status></li><li><Status kind="good">Verified by the team</Status></li><li><Status kind="wait">Closed, never retested</Status></li></ul>
        </article>
      </div>
      <p className="u-sm u-soft">The key, codes and domain above are examples.</p>
    </section>
  );
}

const ANSWERS = [
  [`Can ${BRAND} read my report?`, "No. It is encrypted in your browser for the program’s defenders. We store the sealed version, plus the system, kind, severity, status and dates."],
  ["Do I need an account to report?", "No. You can report as a guest. You choose a passphrase and save a small recovery file, and that file is how you get back to the report."],
  ["What if I lose my recovery file?", "We cannot recreate it, because we never had what is inside it. You can send a new report and mention the old number."],
  ["Does closed always mean fixed?", "No, and we say so. A report closes as verified only after a passing retest. If nobody retested it, it closes as unverified and stays marked that way."],
  ["Who decides the reward?", `The program does. ${BRAND} does not set, hold or pay rewards.`],
];

export function Questions() {
  return (
    <section className={styles.sheet}>
      <div className={`u-wrap ${styles.section} ${styles.questions}`}>
        <div>
          <h2>Questions people ask first</h2>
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

export function Invite() {
  return (
    <section className={styles.invite}>
      <div className={`u-wrap ${styles.inviteGrid}`}><ClaimAddress /></div>
      <svg className={styles.shelf} viewBox="0 0 1600 260" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
        <Line d="M0 236H1600" />
        {[150, 390, 630, 970, 1210, 1450].map((x, i) => <At key={x} x={x} y={150} s={0.58} dim><Jar sealed={i % 2 === 0}><At y={50} r={i * 37} s={0.8}><Beetle caught /></At></Jar></At>)}
        <At x={800} y={235} s={0.36}><Wren /></At>
      </svg>
    </section>
  );
}
