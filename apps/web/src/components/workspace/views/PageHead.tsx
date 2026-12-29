import type { ReactNode } from "react";
import styles from "./views.module.css";

/** The first line of a workspace page: its name, one sentence, and the main action. */
export function PageHead({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className={styles.top}><div><h1>{title}</h1>{children && <p className="u-soft">{children}</p>}</div>{action}</div>;
}
