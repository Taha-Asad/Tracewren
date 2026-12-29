import Link from "next/link";
import { Breaks } from "@/components/ui/Breaks";
import { Icon } from "@/components/ui/Icon";
import { CopyButton } from "./CopyButton";
import styles from "./page.module.css";

/** The person to ask about the rules. Problems never go by email, because an email is not sealed. */
export function ProgramContact({ email, report, own }: { email: string; /** Where to report, unless the program is paused. */ report?: string; /** The visitor belongs to the team that answers here. */ own?: boolean }) {
  return (
    <section id="contact">
      <h2>{own ? "Where researchers ask you" : "Questions about the rules?"}</h2>
      <a className={styles.address} href={`mailto:${email}`}><Breaks text={email} /></a>
      <div className="u-row"><CopyButton text={email} what="address">Copy the address</CopyButton></div>
      <p className={styles.never}><Icon name="lock" size={20} /><span>{own ? "Researchers are told never to send a problem by email." : <>Found a problem? Never send it by email. {report ? <><Link href={report}>Send a report</Link>, which is sealed first.</> : "Wait until the program takes reports again."}</>}</span></p>
    </section>
  );
}
