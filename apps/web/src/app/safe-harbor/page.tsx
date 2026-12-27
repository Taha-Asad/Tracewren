import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { HarborArt } from "@/components/text/art";
import { TextPage } from "@/components/text/TextPage";
import styles from "@/components/text/text.module.css";

export const metadata: Metadata = { title: "Standard safe harbor terms", description: "What a program promises researchers when it uses the standard terms, and what it expects of them." };

/** Changing the wording changes what companies have promised: give it a new date, and tell the programs that use it. */
const VERSION = "27 December 2026";

const PARTS = [
  { id: "promises", label: "What we promise" },
  { id: "expectations", label: "What we expect of you" },
  { id: "limits", label: "What these terms cannot do" },
];

const PROMISES: Array<{ icon: IconName; title: string; text?: string }> = [
  { icon: "unlock", title: "Authorized under anti-hacking laws.", text: "We will not start or support legal action against you for accidental, good-faith violations of the rules." },
  { icon: "key", title: "Authorized under anti-circumvention laws.", text: "We will not bring a claim against you for getting around technical controls." },
  { icon: "file", title: "Exempt from our own terms of use", text: "where they would get in the way of security research. We waive those restrictions for this work only." },
  { icon: "check", title: "Lawful, helpful to the security of the internet, and done in good faith." },
];

const ASKS: Array<[IconName, string]> = [
  ["scope", "Test only what the program lists as in scope."],
  ["people", "Avoid harming people’s privacy, destroying data or interrupting the service."],
  ["eye", "Look at no more data than you need to show the problem, and stop when you reach somebody’s personal data."],
  ["clock", "Report what you find through the program’s page, and give the team time to fix it before you tell others."],
  ["globe", "Follow the laws that apply to you."],
];

/** SRS BR-2.4: adapted from the disclose.io core terms, which are in the public domain (CC0 1.0). */
export default function SafeHarborPage() {
  return (
    <TextPage
      title="Standard safe harbor terms" art={<HarborArt />} parts={PARTS}
      lead="A program that uses these terms makes the promises below to everybody who looks for security problems in good faith and keeps to its rules."
      facts={<>Version of {VERSION}. “We” is the company that runs the program. “You” is the researcher.</>}
    >
      <section id="promises">
        <h2>What we promise</h2>
        <p>When you do research under our program’s rules, we consider it to be:</p>
        <ul className={styles.promises}>
          {PROMISES.map((p) => <li key={p.title}><Icon name={p.icon} size={30} /><div><strong>{p.title}</strong>{p.text}</div></li>)}
        </ul>
        <p>If somebody else takes legal action against you and you kept to the rules, we will take steps to make known that you did.</p>
      </section>
      <section id="expectations">
        <h2>What we expect of you</h2>
        <ul className={styles.asks}>{ASKS.map(([icon, text]) => <li key={text}><Icon name={icon} size={26} />{text}</li>)}</ul>
        <p className={styles.ask}>Not sure whether something is allowed? Ask before you go further.</p>
      </section>
      <section id="limits" className={styles.paper}>
        <h2>What these terms cannot do</h2>
        <p>They cover only legal claims that the company itself controls. They do not bind other companies, such as its hosting provider, or public authorities. A program’s own scope and rules apply as well, and where a program wrote its own terms, those count instead of these.</p>
      </section>
      <footer className={styles.end}>
        <p className="u-soft">Adapted from the <a href="https://github.com/disclose/dioterms" target="_blank" rel="noopener noreferrer">disclose.io terms</a>, which are free for everyone to use (CC0 1.0). This page is not legal advice.</p>
        <div className="u-row"><ButtonLink href="/programs">Find a program</ButtonLink><ButtonLink href="/learn" kind="quiet">Guide for researchers</ButtonLink></div>
      </footer>
    </TextPage>
  );
}
