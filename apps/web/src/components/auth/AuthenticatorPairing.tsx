"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import styles from "./AuthFrame.module.css";

/** QR code plus the key to type by hand. Both are made in this browser. */
export function AuthenticatorPairing({ qr, secret }: { qr: string; secret: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className={styles.pairing}>
      <div className={styles.qr}>
        {/* eslint-disable-next-line @next/next/no-img-element -- data URL generated in the browser */}
        {qr ? <img src={qr} alt="QR code for your authenticator app" width={152} height={152} /> : "Making the code"}
      </div>
      <div className={styles.secret}>
        <strong>Scan it with your authenticator app</strong>
        <span className="u-sm u-soft">Or enter this key by hand:</span>
        <code className="u-mono">{secret.match(/.{1,4}/g)?.join(" ") || secret}</code>
        <Button kind="quiet" icon={copied ? "check" : "copy"} onClick={() => void copy()}>{copied ? "Copied" : "Copy key"}</Button>
      </div>
    </div>
  );
}
