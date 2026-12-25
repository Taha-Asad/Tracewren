import type { ReactNode } from "react";
import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { PageTurn } from "@/components/site/PageTurn";
import { At, Beetle, Drum, Frame, Glass, Jar, Key, Line, Padlock, Roll } from "@/components/landing/comic/ink";
import { Inked } from "@/components/landing/Inked";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { SecurityContact } from "./SecurityContact";
import { SealedView } from "./SealedView";
import styles from "./security.module.css";

const Art = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 300 260" aria-hidden="true" focusable="false">{children}</svg>;

const JOURNEY: Array<{ title: string; text: string; art: ReactNode }> = [
  { title: "Written here", text: "The report is typed in the researcher’s browser. The draft stays there.", art: <At x={35} y={40}><Frame w={230} h={190}><Line at={0.15} d="M24 74H150M24 104H190M24 134H120" /><At x={176} y={140} r={20} s={0.6}><Beetle at={0.2} /></At></Frame></At> },
  { title: "Sealed here", text: "The browser locks it for your team’s keys before anything is sent.", art: <At x={150} y={138} s={0.76}><Jar sealed at={0.05}><At y={50} r={18}><Beetle at={0.2} /></At></Jar></At> },
  { title: "Kept by us", text: "We store the locked copy, and the label that tells us whose it is.", art: <><At x={150} y={60}><Drum w={210} h={160} /></At><At x={150} y={140} s={1.1}><Padlock at={0.2} /></At></> },
  { title: "Opened by you", text: "Your key unlocks it on your own device. We never see that happen.", art: <><At x={42} y={86} r={10} s={0.86}><Key at={0.05} /></At><At x={186} y={164} s={0.62} r={-30}><Beetle at={0.2} /></At><At x={186} y={164} s={0.72}><Glass at={0.25} /></At></> },
];

const LABEL: Array<[string, string]> = [
  ["The system it is about", "so it reaches the right program"],
  ["The kind of problem", "one of a short list"],
  ["The severity score", "so the deadline can be set"],
  ["Status and dates", "so late reports are noticed"],
  ["The fixing commit", "so it can be checked against your code"],
  ["Who sent it", "your account, or a random number for guests"],
  ["Sizes of attached files", "but not their names"],
];
const SEALED = ["The title", "The description and the steps", "Attached files and their names", "Messages with the researcher", "The team’s private notes"];

const KEYS: Array<{ title: string; text: string; art: ReactNode }> = [
  { title: "Your team’s keys", text: "Each person has their own. It is stored in their browser, locked with their passphrase, and closes itself after 15 minutes without use.", art: <At x={50} y={126} s={0.92}><Key /></At> },
  { title: "The researcher’s file", text: "Guests save a small recovery file, locked with a passphrase they choose. It is their only way back to the report.", art: <At x={90} y={20} s={0.84}><Roll w={150} h={200} at={0.05} /></At> },
  { title: "The spare key", text: "The program owner makes a recovery key during setup and keeps it offline. We hold only the public half, which can lock but not open.", art: <At x={150} y={126} s={1.7}><Padlock open at={0.05} /></At> },
];

const LIMITS: Array<[string, string]> = [
  ["A lost recovery file", "We cannot recreate it, because we never had what is inside."],
  ["A device somebody else controls", "If a computer is infected, whatever its owner can open, the intruder can read too."],
  ["The page itself", "Your browser runs the code we send it. Sealing in the browser protects against our database being read, not against us sending you a bad page."],
  ["The label", "It is readable to us, so it could leak. Do not put secrets in a system’s name."],
];

export function SecurityPage() {
  return (
    <PageTurn>
      <div id="top" className="u-public">
        <Navbar />
        <main id="content">
          <section className={styles.top}>
            <div className="u-wrap">
              <div className={styles.topWords}><h1>We hold the jar. You hold the key.</h1><p className="u-lead">Follow one report from the person who writes it to the person who fixes it. It is open at both ends and closed the whole way between.</p></div>
              <ol className={styles.journey}>
                {JOURNEY.map((s, i) => <Inked as="li" key={s.title}><Art>{s.art}</Art><h2><span>{i + 1}</span>{s.title}</h2><p>{s.text}</p></Inked>)}
              </ol>
            </div>
          </section>
          <section className={styles.split} aria-labelledby="split-title">
            <h2 id="split-title" className="u-sr">What we can read and what we cannot</h2>
            <div>
              <h3>On the label. <span>We can read this.</span></h3>
              <dl>{LABEL.map(([what, why]) => <div key={what}><dt>{what}</dt><dd>{why}</dd></div>)}</dl>
            </div>
            <div>
              <h3>In the jar. <span>We can’t.</span></h3>
              <ul>{SEALED.map((s) => <li key={s}><Icon name="lock" size={26} />{s}</li>)}</ul>
            </div>
          </section>
          <section className={`u-wrap ${styles.look}`}>
            <div><h2>See it from our side.</h2><p className="u-lead u-soft">The same example report, before and after it reaches us.</p></div>
            <SealedView />
          </section>
          <section className={styles.keys}>
            <div className="u-wrap">
              <h2>Three keys.<br />We have none of them.</h2>
              <div>{KEYS.map((k) => <Inked as="article" key={k.title}><Art>{k.art}</Art><div><h3>{k.title}</h3><p>{k.text}</p></div></Inked>)}</div>
            </div>
          </section>
          <section className={`u-wrap ${styles.limits}`}>
            <div><h2>What we can’t protect you from.</h2><p className="u-lead u-soft">No system covers everything. These are the gaps we know about.</p></div>
            <dl>{LIMITS.map(([what, why]) => <div key={what}><dt>{what}</dt><dd>{why}</dd></div>)}</dl>
          </section>
          <section id="contact" className={styles.close}>
            <div className="u-wrap"><div><h2>Found a hole in ours?</h2><ButtonLink href="/guide#researchers" size="lg" kind="plain" trail="arrow">How to report it well</ButtonLink></div><SecurityContact /></div>
          </section>
        </main>
        <Footer />
      </div>
    </PageTurn>
  );
}
