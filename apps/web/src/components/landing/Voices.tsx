import type { ReactNode } from "react";
import { At, Beetle, Commits, Glass, Jar, Key, Line, Wren } from "./comic/ink";
import { Inked } from "./Inked";
import styles from "./voices.module.css";

/** Made-up quotes: nobody has been quoted, so each is signed with a role and the section says what they are. */
const VOICES: Array<{ quote: string; who: string; where: string; art: ReactNode }> = [
  { quote: "I sent it as a guest, kept one small file, and got to say whether the fix worked.", who: "A researcher", where: "reports in the evenings", art: <><At x={56} y={62} s={0.5}><Beetle /></At><At x={56} y={60} s={0.44}><Glass /></At></> },
  { quote: "The first fix failed and the record says so. That is why I believe the second one.", who: "A security lead", where: "at a payments company", art: <At x={65} y={70} s={0.36}><Jar sealed><At y={50}><Beetle caught /></At></Jar></At> },
  { quote: "I pick the commit, say it is live, and stop chasing people for an answer.", who: "A developer", where: "on a team of six", art: <At x={36} y={20} s={0.5}><Commits /></At> },
  { quote: "The provider can’t read our reports. That was a short talk with legal, for once.", who: "A founder", where: "with a first program", art: <At x={34} y={66} s={0.4}><Key /></At> },
];

export function Voices() {
  return (
    <section className={styles.voices} aria-labelledby="voices-title">
      <Inked className={`u-wrap ${styles.wall}`}>
        <div className={styles.head}>
          <h2 id="voices-title">What it should feel like.</h2>
          <p>Example quotes, written by us to show who this is for. They are not from real customers.</p>
          <svg viewBox="0 0 420 250" aria-hidden="true" focusable="false"><Line d="M0 226H420" /><At x={120} y={226} s={0.4}><Wren /></At><At x={318} y={152} s={0.66}><Jar sealed at={0.2}><At y={50}><Beetle at={0.3} /></At></Jar></At></svg>
        </div>
        <ul>
          {VOICES.map((v) => (
            <li key={v.who}>
              <figure>
                <blockquote>{v.quote}</blockquote>
                <figcaption><svg viewBox="0 0 130 130" aria-hidden="true" focusable="false">{v.art}</svg><span><strong>{v.who}</strong>{v.where}</span></figcaption>
              </figure>
            </li>
          ))}
        </ul>
      </Inked>
    </section>
  );
}
