import { Breaks } from "@/components/ui/Breaks";
import { Icon } from "@/components/ui/Icon";
import styles from "./page.module.css";

export interface ProgramScopeTablesProps {
  inScope: string[];
  outOfScope: string[];
}

function ScopeList({ title, rows, empty, no }: { title: string; rows: string[]; empty: string; no?: boolean }) {
  return (
    <div data-no={no ? "" : undefined}>
      <h3>{title}</h3>
      {rows.length === 0 ? <p className="u-soft">{empty}</p> : (
        <ul>{rows.map((asset) => <li key={asset} className="u-mono"><Icon name={no ? "x" : "check"} size={20} weight={2} /><span><Breaks text={asset} /></span></li>)}</ul>
      )}
    </div>
  );
}

/** FR-2.4: the program's structured IN_SCOPE and OUT_OF_SCOPE lists, exactly as the owner set them. */
export function ProgramScopeTables({ inScope, outOfScope }: ProgramScopeTablesProps) {
  return (
    <section id="scope">
      <h2>Scope</h2>
      <div className={styles.scope}>
        <ScopeList title="You may test" rows={inScope} empty="The program has not listed in-scope assets yet. Ask before testing." />
        <ScopeList title="Leave these alone" rows={outOfScope} empty="Nothing is listed as out of scope." no />
      </div>
    </section>
  );
}
