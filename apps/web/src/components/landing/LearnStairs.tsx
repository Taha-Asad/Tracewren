"use client";

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { RESEARCHER_STEPS, TEAM_STEPS } from "@/components/learn/steps";
import { ButtonLink } from "@/components/ui/Button";
import styles from "./landing.module.css";

export function LearnStairs() {
  const [side, setSide] = useState<"Researcher" | "Team">("Researcher");
  const href = side === "Team" ? "/learn/teams" : "/learn";
  return (
    <section className={`u-wrap ${styles.section}`} id="learn">
      <div className="u-row" style={{ justifyContent: "space-between", alignItems: "flex-end", gap: 24, marginBottom: 32 }}>
        <div className="u-stack">
          <h2 style={{ fontSize: "var(--type-h1)" }}>Learn it in five steps.</h2>
          <p className="u-lead u-soft" style={{ maxWidth: 640 }}>Never sent a report before? Follow the beetle.</p>
        </div>
        <div className="u-seg" role="group" aria-label="Whose guide">
          {(["Researcher", "Team"] as const).map((s) => <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)}>{s}</button>)}
        </div>
      </div>
      <ol className={styles.stairs}>
        {(side === "Team" ? TEAM_STEPS : RESEARCHER_STEPS).map((step, i) => (
          <li key={step.title} style={{ "--i": i } as CSSProperties}>
            <Link href={href}><span>{step.art(230)}</span><h3>{i + 1}. {step.title}</h3><span className="u-soft">{step.text}</span></Link>
          </li>
        ))}
      </ol>
      <ButtonLink href={href} size="lg" trail="arrow">Open the guide</ButtonLink>
    </section>
  );
}
