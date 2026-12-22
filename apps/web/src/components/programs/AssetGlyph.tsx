import type { AssetKind } from "@/lib/public-programs";
import styles from "./programs.module.css";

const PATHS: Record<AssetKind, string> = {
  web: "M4 7h24v18H4zM4 12h24M7 9.5h.1M10 9.5h.1",
  api: "M12 9l-7 7l7 7M20 9l7 7l-7 7M18 7l-4 18",
  mobile: "M10 4h12v24H10zM14.5 7h3",
  desktop: "M4 6h24v16H4zM12 27h8M16 22v5",
};

/** A small drawing of the kind of system a program covers. The words beside it say the same. */
export function AssetGlyph({ kind }: { kind: AssetKind }) {
  return <svg className={styles.glyph} viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={PATHS[kind]} /></svg>;
}
