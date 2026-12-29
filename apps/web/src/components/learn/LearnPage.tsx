import Link from "next/link";
import { Inked } from "@/components/landing/Inked";
import { SitePage } from "@/components/site/SitePage";
import { ButtonLink } from "@/components/ui/Button";
import type { LearnStep } from "./steps";
import styles from "./learn.module.css";

export function LearnPage({ side, title, steps, ready }: { side: "researcher" | "team"; title: string; steps: LearnStep[]; ready: { text: string; label: string; href: string } }) {
  const team = side === "team";
  return (
    <SitePage>
      <div className={styles.head}>
        <div>
          <h1>{title}</h1>
          <p className="u-lead u-soft">Five steps, in the order they happen.</p>
          <ButtonLink href={team ? "/guide#teams" : "/guide#researchers"} kind="plain" trail="arrow">Read it as a picture book</ButtonLink>
        </div>
        <nav className="u-seg" aria-label="Whose guide">
          <Link href="/learn" aria-current={team ? undefined : "page"}>Researcher</Link>
          <Link href="/learn/teams" aria-current={team ? "page" : undefined}>Team</Link>
        </nav>
      </div>
      <ol className={styles.path}>
        {steps.map((step, i) => (
          <Inked as="li" key={step.title}>
            <span className={styles.number} aria-hidden="true">{i + 1}</span>
            <div className={styles.words}>
              <h2>{step.title}</h2>
              <p className="u-lead u-soft">{step.text}</p>
              {step.link && <ButtonLink href={step.link.href} kind="plain" trail="arrow">{step.link.label}</ButtonLink>}
            </div>
            <div className={styles.picture}>{step.art(340)}</div>
          </Inked>
        ))}
      </ol>
      <aside className={`on-deep ${styles.ready}`}>
        <div><h2 style={{ fontSize: "var(--type-h3)" }}>Ready to try it?</h2><p>{ready.text}</p></div>
        <ButtonLink href={ready.href} kind="deep" size="lg">{ready.label}</ButtonLink>
      </aside>
    </SitePage>
  );
}
