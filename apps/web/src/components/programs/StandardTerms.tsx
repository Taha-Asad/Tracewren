import Link from "next/link";
import styles from "./page.module.css";

/** Shown in place of rules of its own, when a program uses the standard terms. */
export function StandardTerms() {
  return (
    <>
      <p><Link href="/safe-harbor" className={styles.terms}>Standard safe harbor terms</Link> applied.</p>
      <p>If you act in good faith and stay within the scope, this program will not take legal action against you. The terms say exactly what it promises and what it expects of you.</p>
    </>
  );
}
