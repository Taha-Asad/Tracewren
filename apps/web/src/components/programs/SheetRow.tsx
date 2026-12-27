import type { ReactNode } from "react";
import styles from "./programs.module.css";

/** One part of the program's sheet: what it is on the left, the answer on the right. On phones the answer is below. */
export function SheetRow({ title, beside, testId, children }: { title: string; /** A short state under the title. */ beside?: ReactNode; testId?: string; children: ReactNode }) {
  return (
    <section className={styles.part} data-testid={testId}>
      <header><h2>{title}</h2>{beside}</header>
      <div>{children}</div>
    </section>
  );
}
