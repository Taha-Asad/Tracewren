import Link from "next/link";
import { SitePage } from "@/components/site/SitePage";
import { ButtonLink } from "@/components/ui/Button";
import type { LearnStep } from "./steps";
import styles from "./learn.module.css";

export function LearnPage({ side, title, steps, ready }: { side: "researcher" | "team"; title: string; steps: LearnStep[]; ready: { text: string; label: string; href: string } }) {
  const centre = side === "team";
  return (
    <SitePage>
      <div className={styles.head}>
        <div>
          <h1>{title}</h1>
          <p className="u-lead u-soft">Five steps, in the order they happen.</p>
        </div>
        <nav className="u-seg" aria-label="Whose guide">
          <Link href="/learn" aria-current={centre ? undefined : "page"}>Researcher</Link>
          <Link href="/learn/teams" aria-current={centre ? "page" : undefined}>Team</Link>
        </nav>
      </div>
      <ol className={`${styles.path} ${centre ? styles.centre : styles.list}`}>
        {steps.map((step, i) => (
          <li key={step.title}>
            <span className={styles.number} aria-hidden="true">{i + 1}</span>
            <div className={styles.words}>
              <h2>{step.title}</h2>
              <p className="u-lead u-soft">{step.text}</p>
              {step.link && <ButtonLink href={step.link.href} kind="plain" trail="arrow">{step.link.label}</ButtonLink>}
            </div>
            <div className={styles.picture}>{step.art(centre ? 460 : 390)}</div>
          </li>
        ))}
      </ol>
      <aside className={`on-deep ${styles.ready}`}>
        <div><h2 style={{ fontSize: "var(--type-h3)" }}>Ready to try it?</h2><p>{ready.text}</p></div>
        <ButtonLink href={ready.href} kind="deep" size="lg">{ready.label}</ButtonLink>
      </aside>
    </SitePage>
  );
}
