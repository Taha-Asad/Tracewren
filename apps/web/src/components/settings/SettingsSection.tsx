import type { ReactNode } from "react";
import styles from "./settings.module.css";

/** One titled block on the settings page. */
export function SettingsSection({ id, title, description, children }: { id: string; title: string; description: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`u-panel u-enter ${styles.section}`}>
      <header><h2 id={`${id}-title`}>{title}</h2><p className="u-soft">{description}</p></header>
      <div>{children}</div>
    </section>
  );
}
