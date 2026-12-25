"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import styles from "./security.module.css";

const SEALED: Array<[string, string, string]> = [
  ["Title", "Workspace export crosses the authorization boundary", "tOaT0lu3ioop9h8ONukwaZ0xNRWagL8sXRTu+QaRE3ISQJmPOlL6"],
  ["What happened", "I changed workspace_id in the export request and got someone else’s file. Both workspaces are mine, so no customer data was touched.", "ZAWw3gpzlEvDTYgOSsNCH2GqmGg4MIMQZaJX3I0K3t7clItA8pohvtgg/e6C4NsbRtY4N1QYBUsPVyuXrfXPF2IhEZ3aVkzJfKKWwSz5SsFSG8IbdLgWig0Igsy1ANkeYx1S1V2r"],
  ["Attached file", "evidence-request.txt", "V66yDU3Z1pICuSScXpU+q0LkR7mWb2"],
];

/** One report, seen by the two sides. Switching sides changes only what is sealed. */
export function SealedView() {
  const [ours, setOurs] = useState(false);
  return (
    <div className={styles.sealed}>
      <div className="u-seg" role="group" aria-label="Who is looking at the report">
        <button type="button" aria-pressed={!ours} onClick={() => setOurs(false)}>Your team opens it</button>
        <button type="button" aria-pressed={ours} onClick={() => setOurs(true)}>We look at it</button>
      </div>
      <div className={styles.paper} data-ours={ours ? "" : undefined} aria-live="polite">
        <p className={styles.paperState}><Icon name={ours ? "lock" : "unlock"} size={22} />{ours ? "Locked. We do not have the key." : "Open. Your key unlocked it on this device."}</p>
        <dl>
          {SEALED.map(([name, text, cipher]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd key={String(ours)}>{ours ? <><span className="u-sr">Sealed, unreadable text</span><span aria-hidden="true">{cipher}</span></> : text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
