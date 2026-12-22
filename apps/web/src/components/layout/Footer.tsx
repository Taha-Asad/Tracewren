import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { LegalLinks } from "@/components/legal/LegalLinks";
import { Icon, Mark } from "@/components/ui/Icon";
import styles from "@/components/site/site.module.css";

const INDEX = [
  { title: "I found something", links: [["Find a program", "/programs"], ["Get back to a report", "/report/restore"], ["Guide for researchers", "/learn"]] },
  { title: "I run a program", links: [["Start a program", "/workspace/new"], ["Guide for teams", "/learn/teams"], ["Sign in", "/auth/login"]] },
  { title: "About us", links: [["What we can read", "/#security"], ["Our security.txt", "/.well-known/security.txt"], ["Severity calculator", "/cvss"]] },
] as const;

export function Footer() {
  return (
    <footer className={`on-deep ${styles.footer}`}>
      <div className="u-wrap">
        <div className={styles.nameRow}>
          <div className={styles.name}><Mark size={64} />{BRAND}</div>
          <p className="u-lead">Private bug bounty,<br />with proof the fix worked.</p>
        </div>
        {INDEX.map((row) => (
          <nav key={row.title} className={styles.index} aria-label={row.title}>
            <h2>{row.title}</h2>
            {row.links.map(([label, href]) => <Link key={href} href={href} prefetch={href.startsWith("/.") ? false : undefined}>{label}</Link>)}
            {row.title === "About us" && <LegalLinks />}
          </nav>
        ))}
        <div className={styles.small}>
          <span>By Wreckwright. Final year project, 2026.</span>
          <a href="#top">Back to the top <Icon name="arrow" size={16} /></a>
        </div>
      </div>
    </footer>
  );
}
