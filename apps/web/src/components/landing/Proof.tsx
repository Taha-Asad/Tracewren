import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { BRAND } from "@/lib/brand";
import { ClaimAddress } from "./ClaimAddress";
import { At, Beetle, Glass, Jar, Line, Wren } from "./comic/ink";
import { Inked } from "./Inked";
import styles from "./landing.module.css";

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
          <ButtonLink href="/guide" kind="plain" trail="arrow">Open the field guide</ButtonLink>
          <Inked><svg className={styles.questionsArt} viewBox="0 0 420 330" aria-hidden="true" focusable="false">
            <Line d="M0 300H420" /><At x={150} y={300} s={0.44}><Wren /></At>
            <At x={318} y={252} s={0.55} r={-62}><Beetle at={0.1} /></At><At x={318} y={252} s={0.72} r={-100}><Glass r={86} at={0.25} /></At>
          </svg></Inked>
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
      <Inked><svg className={styles.shelf} viewBox="0 0 1600 260" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
        <Line d="M0 236H1600" />
        {[150, 390, 630, 970, 1210, 1450].map((x, i) => <At key={x} x={x} y={150} s={0.58} dim><Jar sealed at={i * 0.06}><At y={50} r={i * 37} s={0.8}><Beetle caught /></At></Jar></At>)}
        <At x={800} y={235} s={0.36}><Wren /></At>
      </svg></Inked>
    </section>
  );
}
