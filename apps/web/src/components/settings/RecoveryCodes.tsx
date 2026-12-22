"use client";

import { BRAND } from "@/lib/brand";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { downloadTextFile } from "@/lib/settings-api";
import styles from "./settings.module.css";

/** FR-1.3d: shown once, right after they are made. Only their fingerprints are on the server. */
export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <div className="u-stack" role="group" aria-label="Your new recovery codes">
      <Note kind="wait" title="Save these now. They are not shown again.">Each one signs you in once if you lose your phone. Any older codes stopped working.</Note>
      <ul className={styles.codes}>{codes.map((c) => <li key={c} className="u-mono">{c}</li>)}</ul>
      <div className="u-row">
        <Button icon="download" onClick={() => downloadTextFile(`${BRAND.toLowerCase()}-recovery-codes.txt`, `${BRAND} recovery codes. Each works once.\n\n${codes.join("\n")}\n`)}>Download</Button>
        <Button kind="quiet" onClick={onDone}>I have saved them</Button>
      </div>
    </div>
  );
}
