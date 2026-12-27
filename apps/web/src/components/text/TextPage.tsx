import type { ReactNode } from "react";
import { SectionBar } from "@/components/programs/SectionBar";
import { SitePage } from "@/components/site/SitePage";
import styles from "./text.module.css";

export interface TextPart { id: string; label: string }

/**
 * A page that is mostly words, such as terms: a navy opening with a drawing, then the text with its contents beside it.
 * Below 961 px the contents become the same sliding bar a program page has.
 */
export function TextPage({ title, lead, facts, art, parts = [], children }: { title: string; lead: ReactNode; /** Small print under the lead, such as the version. */ facts?: ReactNode; art: ReactNode; parts?: TextPart[]; children?: ReactNode }) {
  const contents = parts.length > 1;
  return (
    <SitePage wide>
      <header className={styles.top}>
        <div className="u-wrap">
          <div className={styles.words}>
            <h1>{title}</h1>
            <p className="u-lead">{lead}</p>
            {facts && <p className={styles.facts}>{facts}</p>}
          </div>
          <svg className={styles.art} viewBox="0 0 460 340" aria-hidden="true" focusable="false">{art}</svg>
        </div>
      </header>
      {children && (
        <div className={styles.layout} data-contents={contents ? "" : undefined}>
          {contents && <SectionBar side parts={parts} />}
          <article className={styles.text}>{children}</article>
        </div>
      )}
    </SitePage>
  );
}
