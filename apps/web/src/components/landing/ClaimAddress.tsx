"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import styles from "./landing.module.css";

const slugOf = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 40);
const nameOf = (slug: string) => slug.split("-").filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

/** The first real step of setup: the address typed here is carried into the workspace form. */
export function ClaimAddress({ beetle }: { beetle: ReactNode }) {
  const [value, setValue] = useState("");
  const slug = value.replace(/-+$/, "") || "northstar";
  return (
    <>
      <div className={styles.inviteWords}>
        <h2 className="u-hero">Give people a safe way to tell you.</h2>
        <p className="u-lead">Pick your address. Your program page starts here.</p>
        <form className={styles.claim} action="/workspace/new" method="get">
          <label htmlFor="claim-address">/programs/</label>
          <input id="claim-address" name="address" value={value} onChange={(e) => setValue(slugOf(e.target.value))} placeholder="northstar" autoComplete="off" spellCheck={false} />
          <Button type="submit" size="lg" trail="arrow">Start</Button>
        </form>
        <p className="u-sm">Seven steps. You need access to your domain’s DNS and an authenticator app.</p>
        <p className="u-row" style={{ gap: 8, marginTop: 24 }}>
          Found a problem in someone else’s system? <Link className="touch-link" style={{ fontWeight: 600 }} href="/programs">Report it privately</Link>
        </p>
      </div>
      <div className={styles.preview} aria-hidden="true">
        {beetle}
        <div className={styles.previewBar}><Icon name="lock" size={16} />/programs/{slug}</div>
        <div className={styles.previewBody}>
          <h3>{nameOf(slug)}</h3>
          <p className="u-body u-soft">We want to hear about anything that puts our customers at risk.</p>
          <div>
            <h4>You may test</h4>
            <ul>
              <li className="u-mono"><Icon name="check" weight={2.2} />app.{slug}.example</li>
              <li className="u-mono"><Icon name="check" weight={2.2} />api.{slug}.example</li>
              <li style={{ color: "var(--c-teal)" }}><Icon name="plus" />Add another system</li>
            </ul>
          </div>
        </div>
      </div>
    </>
  );
}
