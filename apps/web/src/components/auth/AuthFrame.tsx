import type { ReactNode } from "react";
import { Figure } from "@/components/figures/Figure";
import { BrandLogo } from "@/components/layout/BrandLogo";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { PageTurn } from "@/components/site/PageTurn";
import styles from "./AuthFrame.module.css";

interface AuthFrameProps {
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  /** Line under the form, e.g. the sign-in link. */
  footer?: ReactNode;
  wide?: boolean;
  /** The scene beside the form. Hidden on small screens, where the form is what matters. */
  art?: ReactNode;
  caption?: ReactNode;
}

/** Sign-in, registration and recovery: the form on the left, one scene with one plain sentence on the right. */
export function AuthFrame({ title, subtitle, children, footer, wide, art = <Figure name="unseal" width={400} />, caption = "Signing in opens your workspace. Your key opens the reports." }: AuthFrameProps) {
  return (
    <PageTurn>
      <div className={styles.page}>
        <div className={styles.formSide}>
          <header className={styles.topbar}><BrandLogo /><ThemeToggle /></header>
          <main className={styles.main}>
            <section className={styles.form} data-wide={wide ? "" : undefined} aria-labelledby="auth-title">
              <div className={styles.head}>
                <h1 id="auth-title" style={{ fontSize: "var(--type-h1)" }}>{title}</h1>
                {subtitle && <p>{subtitle}</p>}
              </div>
              {children}
              {footer && <div className={styles.footer}>{footer}</div>}
            </section>
          </main>
          <footer className={styles.promise}>Private by design. We cannot read reports.</footer>
        </div>
        <aside className={styles.picture}>{art}<p>{caption}</p></aside>
      </div>
    </PageTurn>
  );
}
