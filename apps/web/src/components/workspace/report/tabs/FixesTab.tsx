"use client";

import { useState } from "react";
import { CommitChain } from "@/components/art/CommitChain";
import { RetestFailed } from "@/components/art/RetestFailed";
import { VerifiedFix } from "@/components/art/VerifiedFix";
import { Note, Pairs, StatePanel } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { decryptAndVerifyConfigSnapshot } from "@/lib/openpgp-v6";
import { shortDate, shortTime } from "@/lib/report-words";
import type { AuditEvent } from "../../audit-api";
import { useKeySession } from "../../key-session";
import type { ReportItem } from "../../types";
import type { Remediation } from "../report-actions";
import styles from "../report.module.css";

const STATUS: Record<string, string> = { PROPOSED: "Linked, not live yet", DEPLOYED: "Live, waiting for its test", VERIFIED: "Tested and fixed", FAILED: "Tested, still broken", SUPERSEDED: "Cancelled" };

/** FR-6.3: opens the sealed configuration and compares its fingerprint before showing it. */
function Snapshot({ fix }: { fix: Remediation }) {
  const key = useKeySession();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!fix.configArtifactCiphertext || !fix.configHash) return null;
  const open = async () => {
    if (!key.unlocked) return key.askToUnlock();
    setError(null);
    try {
      const result = await key.withKey((k) => decryptAndVerifyConfigSnapshot({ armoredCiphertext: fix.configArtifactCiphertext!, expectedConfigHash: fix.configHash!, privateKeyArmored: k, passphrase: "" }));
      setText(result.plaintext);
    } catch (err) {
      setText(null);
      setError(err instanceof Error ? err.message : "The configuration could not be opened.");
    }
  };
  return (
    <div className={styles.stack} data-testid="config-snapshot">
      {text !== null && key.unlocked ? <><Note kind="ok" title="This is exactly what was linked. Its fingerprint matches." /><pre className={styles.artifact}>{text}</pre></> : <div><Button kind="quiet" icon="unlock" onClick={() => void open()}>Open and check it</Button></div>}
      {error && <Note kind="bad" title="Do not rely on this configuration">{error}</Note>}
    </div>
  );
}

export function FixesTab({ report, fix, events }: { report: ReportItem; fix: Remediation | null; events: AuditEvent[] | null }) {
  const failures = (events ?? []).filter((e) => e.action === "RETEST_FAILED");
  if (!fix) {
    return <StatePanel art={<CommitChain width={280} />} title="No fix is linked yet.">{report.state === "ACCEPTED" ? "Link the commit or configuration that fixes it. The researcher is only asked to test it once it is live." : "A fix can be linked after the report is accepted."}</StatePanel>;
  }
  return (
    <>
      <section className={`u-panel ${styles.stack}`}>
        <div className="u-row" style={{ justifyContent: "space-between" }}><h2 style={{ fontSize: "var(--type-h3)" }}>Attempt {fix.attemptNo}</h2><span className="u-chip" data-kind={fix.status === "FAILED" ? "ember" : fix.status === "DEPLOYED" ? "honey" : undefined}>{STATUS[fix.status] ?? fix.status}</span></div>
        <Pairs rows={[
          ...(fix.commitSha ? ([["Commit", <span key="c" className="u-mono u-break">{fix.commitSha}</span>], ["Branch", fix.targetBranch || "Not recorded"]] as Array<[string, React.ReactNode]>) : ([["Configuration", <span key="h" className="u-mono u-break">{fix.configHash ? `Fingerprint ${fix.configHash.slice(0, 16)}` : "Not recorded"}</span>]] as Array<[string, React.ReactNode]>)),
          ["Running in", fix.deploymentEnv || "Not live yet"], ["Version", fix.deployedVersion || "Not live yet"], ["Live since", shortTime(fix.deployedAt) ?? "Not live yet"],
        ]} />
        <Snapshot fix={fix} />
      </section>
      {fix.status === "VERIFIED" && <StatePanel art={<VerifiedFix width={260} />} title="This fix was tested again and holds." />}
      {failures.length > 0 && <StatePanel art={<RetestFailed width={240} />} title={failures.length === 1 ? "One retest failed." : `${failures.length} retests failed.`}>{`Last on ${shortDate(failures[0].timestamp)}. What the tester saw is in the conversation.`}</StatePanel>}
    </>
  );
}
