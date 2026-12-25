import { ButtonLink } from "@/components/ui/Button";
import { SeamView } from "./SeamView";
import seam from "./seam.module.css";

export function WhatWeHold() {
  return (
    <section className={`u-wrap ${seam.section}`}>
      <div className={seam.title}><h2>We store the report. We can’t read it.</h2><p className="u-lead u-soft">Same report, both sides of the lock. Drag the line.</p></div>
      <SeamView />
      <div className={seam.label}>
        <p>Only the label stays readable.</p>
        <ul><li>System</li><li>Kind of problem</li><li>Severity</li><li>Status</li><li>Dates</li></ul>
        <ButtonLink href="/security" kind="plain" trail="arrow">How it stays sealed</ButtonLink>
      </div>
    </section>
  );
}
