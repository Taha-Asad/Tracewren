"use client";

import { useState } from "react";
import { Breaks } from "@/components/ui/Breaks";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import Link from "next/link";
import { SheetRow } from "./SheetRow";
import styles from "./programs.module.css";

/** The person to ask about the rules. Problems never go by email, because an email is not sealed. */
export function ProgramContact({ email, report }: { email: string; /** Where to report, unless the program is paused. */ report?: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(email);
      setCopied(true);
    } catch {
      setCopied(false);
    }
    setTimeout(() => setCopied(null), 2500);
  };
  return (
    <SheetRow title="Questions about the rules?">
      <a className={styles.address} href={`mailto:${email}`}><Breaks text={email} /></a>
      <Button kind="plain" icon={copied ? "check" : "copy"} onClick={() => void copy()}>{copied ? "Copied" : "Copy the address"}</Button>
      <p className="u-sr" role="status">{copied ? "The address was copied." : ""}</p>
      {copied === false && <p role="alert">Copying is blocked in this browser. Select the address instead.</p>}
      <p className={styles.never}><Icon name="lock" size={20} /><span>Found a problem? Never send it by email. {report ? <><Link href={report}>Send a report</Link>, which is sealed first.</> : "Wait until the program takes reports again."}</span></p>
    </SheetRow>
  );
}
