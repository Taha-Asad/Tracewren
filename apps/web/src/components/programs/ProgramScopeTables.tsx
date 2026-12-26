import { Breaks } from "@/components/ui/Breaks";
import { Icon } from "@/components/ui/Icon";
import styles from "@/components/intake/intake.module.css";

export interface ProgramScopeTablesProps {
  inScope: string[];
  outOfScope: string[];
}

function ScopeList({ title, rows, empty, no }: { title: string; rows: string[]; empty: string; no?: boolean }) {
  return (
    <section className="u-panel">
      <h2 style={{ fontSize: "var(--type-h3)" }}>{title}</h2>
      {rows.length === 0 ? <p className="u-soft" style={{ marginTop: 10 }}>{empty}</p> : (
        <ul className={styles.scope} data-no={no ? "" : undefined}>{rows.map((asset) => <li key={asset} className="u-mono"><Icon name={no ? "x" : "check"} size={18} weight={2} /><span><Breaks text={asset} /></span></li>)}</ul>
      )}
    </section>
  );
}

/** FR-2.4: the program's structured IN_SCOPE and OUT_OF_SCOPE lists, exactly as the owner set them. */
export function ProgramScopeTables({ inScope, outOfScope }: ProgramScopeTablesProps) {
  return (
    <>
      <ScopeList title="You may test" rows={inScope} empty="The program has not listed in-scope assets yet. Ask before testing." />
      <ScopeList title="Leave these alone" rows={outOfScope} empty="Nothing is listed as out of scope." no />
    </>
  );
}
