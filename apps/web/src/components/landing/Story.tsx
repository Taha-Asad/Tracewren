import { ButtonLink } from "@/components/ui/Button";
import { SealedReport } from "./Sealed";
import styles from "./sealed.module.css";

export function WhatWeHold() {
  return (
    <section className={`u-wrap ${styles.section}`}>
      <div className={styles.title}>
        <h2>We store the report. We can’t read it.</h2>
        <div><p className="u-lead u-soft">It is locked in the researcher’s browser and opened in yours. This is the same report in both places.</p><ButtonLink href="/security" kind="plain" trail="arrow">How it stays sealed</ButtonLink></div>
      </div>
      <SealedReport />
    </section>
  );
}
