import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { HarborArt } from "@/components/text/art";
import { TextPage } from "@/components/text/TextPage";
import styles from "@/components/text/text.module.css";

export const metadata: Metadata = { title: "Standard safe harbor terms", description: "The disclose.io safe harbor text, for programs that use the standard terms." };

/**
 * SRS BR-2.4, DEC-049: the disclose.io text, word for word (CC0 1.0). Do not edit, shorten or explain it inside the section
 * "terms": programs have promised exactly these words. The unchanged file is content/disclose-io-safe-harbor.en-US.md, and
 * safe-harbor.spec.tsx compares the two.
 */
const SOURCE = "https://github.com/disclose/dioterms/blob/0a19d515c89e9905b15f280cfdcaf78d86cc5b32/terms/safe-harbor/en-US.md";

const POINTS: Array<{ icon: IconName; start: string; rest: string }> = [
  { icon: "unlock", start: "Authorized concerning any applicable anti-hacking laws,", rest: "and we will not initiate or support legal action against you for accidental, good-faith violations of this policy;" },
  { icon: "key", start: "Authorized concerning any relevant anti-circumvention laws,", rest: "and we will not bring a claim against you for circumvention of technology controls;" },
  { icon: "file", start: "Exempt from restrictions in our Terms of Service (TOS) and/or Acceptable Usage Policy (AUP)", rest: "that would interfere with conducting security research, and we waive those restrictions on a limited basis; and" },
  { icon: "check", start: "Lawful, helpful to the overall security of the Internet,", rest: "and conducted in good faith." },
];

export default function SafeHarborPage() {
  return (
    <TextPage
      title="Standard safe harbor terms" art={<HarborArt />} parts={[{ id: "terms", label: "Safe Harbor" }, { id: "about", label: "About this text" }]}
      lead="For programs that did not write terms of their own. This is the open text from disclose.io, word for word."
      facts="English version of 5 July 2026"
    >
      <section id="terms">
        <h2>Safe Harbor</h2>
        <p>When conducting vulnerability research, according to this policy, we consider this research conducted under this policy to be:</p>
        <ul className={styles.promises}>
          {POINTS.map((p) => <li key={p.start}><Icon name={p.icon} size={30} /><div><strong>{p.start}</strong> {p.rest}</div></li>)}
        </ul>
        <p>You are expected, as always, to comply with all applicable laws. If legal action is initiated by a third party against you and you have complied with this policy, we will take steps to make it known that your actions were conducted in compliance with this policy.</p>
        <p>If at any time you have concerns or are uncertain whether your security research is consistent with this policy, please submit a report through one of our Official Channels before going any further.</p>
        <blockquote className={styles.paper}>Note that the Safe Harbor applies only to legal claims under the control of the organization participating in this policy, and that the policy does not bind independent third parties.</blockquote>
      </section>
      <section id="about">
        <h2>About this text</h2>
        <p>The company that runs the program is the one speaking above, not us. Its scope and rules are on its program page, and reports are sent from there.</p>
        <p>The words come from the <a href={SOURCE} target="_blank" rel="noopener noreferrer">disclose.io terms</a>, which everyone may use (CC0 1.0). We changed only how they look. This section is not part of the terms, and nothing on this page is legal advice.</p>
        <div className="u-row"><ButtonLink href="/programs">Find a program</ButtonLink><ButtonLink href="/learn" kind="quiet">Guide for researchers</ButtonLink></div>
      </section>
    </TextPage>
  );
}
