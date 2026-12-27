import type { ReactNode } from "react";
import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { PageTurn } from "@/components/site/PageTurn";
import styles from "./site.module.css";

/** Header, one content column and footer for every public page except the landing page. */
export function SitePage({ children, footer = true, wide }: { children: ReactNode; footer?: boolean; /** The page sets its own columns, for a ground that runs from edge to edge. */ wide?: boolean }) {
  return (
    <PageTurn>
      <div className={`u-public ${styles.page}`} id="top">
        <Navbar />
        <main id="content" className={wide ? styles.wide : `u-wrap ${styles.content}`}>{children}</main>
        {footer && <Footer />}
      </div>
    </PageTurn>
  );
}

/** Full-page message: the words on the left, a diagram on the right. */
export function PlainPage({ title, children, actions, art }: { title: string; children: ReactNode; actions: ReactNode; art: ReactNode }) {
  return (
    <SitePage>
      <div className={styles.plainPage}>
        <div>
          <h1 className="u-hero">{title}</h1>
          <p className="u-lead u-soft" style={{ maxWidth: 540 }}>{children}</p>
          <div className="u-row">{actions}</div>
        </div>
        {art}
      </div>
    </SitePage>
  );
}
