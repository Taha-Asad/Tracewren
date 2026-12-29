"use client";

import { useState } from "react";
import { Breaks } from "@/components/ui/Breaks";
import { Icon } from "@/components/ui/Icon";
import { At, Jar, Beetle, Padlock } from "./comic/ink";
import { Inked } from "./Inked";
import styles from "./sealed.module.css";

const TITLE = "tOaT0lu3ioop9h8ONukwaZ0xNRWagL8sXRTu+QaRE3ISQJmPOlL6";
const BODY = "ZAWw3gpzlEvDTYgOSsNCH2GqmGg4MIMQZaJX3I0K3t7clItA8pohvtgg/e6C4NsbRtY4N1QYBUsPVyuXrfXPF2IhEZ3aVkzJfKKWwSz5SsFSG8IbdLgWig0Igsy1ANkeYx1S1V2r";
const FILE = "V66yDU3Z1pICuSScXpU+q0LkR7mWb2";
/** Everything that is not sealed. Keep it as complete as LABEL on the Security page. */
const LABEL: Array<[string, string]> = [["System", "api.example.com"], ["Kind of problem", "Access control"], ["Severity", "8.1, high"], ["Status", "Open"], ["Sent", "24 December"], ["Sent by", "Guest 48213"], ["Fixing commit", "None yet"], ["File size", "2 KB"]];

/** One report in two places at once: whole on the team's screen, sealed on our server. Nobody has to drag anything to see both. */
export function SealedReport() {
  const [tries, setTries] = useState(0);
  return (
    <Inked className={styles.desk}>
      <article className={styles.paper} aria-label="What your team reads">
        <p className={styles.who}><Icon name="unlock" size={22} />On your team’s screen</p>
        <h3>Workspace export crosses the authorization boundary</h3>
        <p className={styles.body}>I changed <code>workspace_id</code> in the export request and got someone else’s file. Both workspaces are mine, so no customer data was touched.</p>
        <h4>How to fix it</h4>
        <p className={styles.body}>Check on the server that the person belongs to the workspace, before the export starts.</p>
        <p className={styles.file}><Icon name="file" size={22} />evidence-request.txt</p>
      </article>
      <div className={styles.lock} aria-hidden="true"><svg viewBox="0 0 100 100" focusable="false"><At x={50} y={52} s={1.05}><Padlock /></At></svg></div>
      <article className={styles.vault} aria-label="What we store">
        <p className={styles.who}><Icon name="lock" size={22} />On our server</p>
        <p className="u-sr">The title, the text and the file, sealed and unreadable.</p>
        <div className={styles.cipher} aria-hidden="true"><code>{TITLE}</code><code>{BODY}</code><code>{FILE}</code></div>
        <div className={styles.try}>
          <svg key={tries} viewBox="-120 -150 240 310" data-shake={tries > 0 || undefined} aria-hidden="true" focusable="false"><Jar sealed><At y={50}><Beetle /></At></Jar></svg>
          <button type="button" onClick={() => setTries((n) => n + 1)}>Try to open it</button>
          <p role="status">{tries > 0 ? "It stays shut. Only your team has the key." : ""}</p>
        </div>
        <div className={styles.label}>
          <h3>The label is all we can read</h3>
          <dl>{LABEL.map(([k, v]) => <div key={k}><dt>{k}</dt><dd><Breaks text={v} /></dd></div>)}</dl>
        </div>
      </article>
    </Inked>
  );
}
