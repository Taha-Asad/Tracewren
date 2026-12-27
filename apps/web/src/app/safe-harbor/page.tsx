import type { Metadata } from "next";
import Link from "next/link";
import { SitePage } from "@/components/site/SitePage";
import { ButtonLink } from "@/components/ui/Button";
import styles from "./safe-harbor.module.css";

export const metadata: Metadata = { title: "Standard safe harbor terms", description: "What a program promises researchers when it uses the standard terms, and what it expects of them." };

/** Changing the wording changes what companies have promised: give it a new date, and tell the programs that use it. */
const VERSION = "27 December 2026";

/** SRS BR-2.4: adapted from the disclose.io core terms, which are in the public domain (CC0 1.0). */
export default function SafeHarborPage() {
  return (
    <SitePage>
      <article className={styles.page}>
        <header>
          <h1>Standard safe harbor terms</h1>
          <p className="u-lead">A program that uses these terms makes the promises below to everybody who looks for security problems in good faith and keeps to its rules.</p>
          <p className="u-soft">Version of {VERSION}. “We” is the company that runs the program. “You” is the researcher.</p>
        </header>
        <section>
          <h2>What we promise</h2>
          <p>When you do research under our program’s rules, we consider it to be:</p>
          <ul>
            <li><strong>Authorized under anti-hacking laws.</strong> We will not start or support legal action against you for accidental, good-faith violations of the rules.</li>
            <li><strong>Authorized under anti-circumvention laws.</strong> We will not bring a claim against you for getting around technical controls.</li>
            <li><strong>Exempt from our own terms of use</strong> where they would get in the way of security research. We waive those restrictions for this work only.</li>
            <li><strong>Lawful, helpful to the security of the internet, and done in good faith.</strong></li>
          </ul>
          <p>If somebody else takes legal action against you and you kept to the rules, we will take steps to make known that you did.</p>
        </section>
        <section>
          <h2>What we expect of you</h2>
          <ul>
            <li>Test only what the program lists as in scope.</li>
            <li>Avoid harming people’s privacy, destroying data or interrupting the service.</li>
            <li>Look at no more data than you need to show the problem, and stop when you reach somebody’s personal data.</li>
            <li>Report what you find through the program’s page, and give the team time to fix it before you tell others.</li>
            <li>Follow the laws that apply to you.</li>
          </ul>
          <p>Not sure whether something is allowed? Ask before you go further.</p>
        </section>
        <section>
          <h2>What these terms cannot do</h2>
          <p>They cover only legal claims that the company itself controls. They do not bind other companies, such as its hosting provider, or public authorities. A program’s own scope and rules apply as well, and where a program wrote its own terms, those count instead of these.</p>
        </section>
        <footer>
          <p className="u-soft">Adapted from the <a href="https://github.com/disclose/dioterms" target="_blank" rel="noopener noreferrer">disclose.io terms</a>, which are free for everyone to use (CC0 1.0). This page is not legal advice.</p>
          <div className="u-row"><ButtonLink href="/programs">Find a program</ButtonLink><Link href="/learn">Guide for researchers</Link></div>
        </footer>
      </article>
    </SitePage>
  );
}
