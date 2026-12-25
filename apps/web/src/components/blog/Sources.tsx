import type { Source } from "./articles";
import styles from "./blog.module.css";

export function Sources({ items }: { items: Source[] }) {
  return <ul className={styles.sources}>{items.map((s) => <li key={s.href}><a href={s.href} rel="noreferrer"><b>{s.by}</b><strong>{s.label}</strong><span>{s.about}</span></a></li>)}</ul>;
}
