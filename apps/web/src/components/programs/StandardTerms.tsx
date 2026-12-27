import Link from "next/link";
import styles from "./page.module.css";

/** Shown in place of rules of its own, when a program uses the standard terms. */
export function StandardTerms() {
  return (
    <>
      <p><Link href="/safe-harbor" className={styles.terms}>Standard safe harbor terms</Link> applied.</p>
      <p>This program did not write terms of its own. It uses the open text from disclose.io. Read it before you test.</p>
    </>
  );
}
