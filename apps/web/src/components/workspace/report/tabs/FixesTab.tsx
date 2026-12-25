"use client";

import { useCallback, useState } from "react";
import { SealedFiles } from "@/components/files/SealedFiles";
import { Figure } from "@/components/figures/Figure";
import { Note, Pairs, StatePanel, Status, type StatusKind } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { decryptAndVerifyConfigSnapshot } from "@/lib/openpgp-v6";
import { shortTime } from "@/lib/report-words";
import { actorWords, type AuditEvent } from "../../audit-api";
import { useKeySession } from "../../key-session";
import type { ReportItem } from "../../types";
import type { Remediation } from "../report-actions";
import { listReportFiles } from "../team-files";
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

/** DEC-048: the files that prove a configuration change. The researcher never gets them. */
function Proof({ report, organizationId, fix }: { report: ReportItem; organizationId: string; fix: Remediation }) {
  const { askToUnlock } = useKeySession();
  const list = useCallback(() => listReportFiles(report, organizationId),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the id of the report is used
    [report.uuid, organizationId]);
  return <SealedFiles bare list={list} onLocked={askToUnlock} groups={[{ id: `proof-${fix.attemptNo}`, title: "Proof of the change", readers: "Only your team can open these.", match: (f) => f.remediationRecordId === fix.id, empty: "No proof file. This fix was linked before proof was required." }]} />;
}

function Attempt({ report, organizationId, fix }: { report: ReportItem; organizationId: string; fix: Remediation }) {
  return (
    <>
      <Pairs rows={[
        ...(fix.commitSha ? ([["Commit", <span key="c" className="u-mono u-break">{fix.commitSha}</span>], ...(fix.repoName ? [["Repository", fix.repoName]] : []), ["Branch", fix.targetBranch || "Not recorded"]] as Array<[string, React.ReactNode]>) : ([["Configuration", <span key="h" className="u-mono u-break">{fix.configHash ? `Fingerprint ${fix.configHash.slice(0, 16)}` : "Not recorded"}</span>]] as Array<[string, React.ReactNode]>)),
        ["Checked", backing(fix)], ["Running in", fix.deploymentEnv || "Not live yet"], ["Version", fix.deployedVersion || "Not live yet"], ["Live since", shortTime(fix.deployedAt) ?? "Not live yet"],
      ]} />
      <Snapshot fix={fix} />
      {!fix.commitSha && fix.configHash && <Proof report={report} organizationId={organizationId} fix={fix} />}
    </>
  );
}

const kindOf = (status: string): StatusKind | undefined => ({ FAILED: "bad", DEPLOYED: "wait", VERIFIED: "good" } as const)[status];

/** What the team and the researcher have recorded about testing, newest first. */
const TESTS: Record<string, { words: string; kind?: StatusKind }> = {
  REMEDIATION_DEPLOYED: { words: "Fix went live, retest asked for" },
  RETEST_FAILED: { words: "Retest failed", kind: "bad" },
  RETEST_VERIFIED_RESEARCHER: { words: "Verified by the researcher", kind: "good" },
  VERIFIED_RESEARCHER: { words: "Verified by the researcher", kind: "good" },
  VERIFIED_INTERNAL: { words: "Verified by the team", kind: "good" },
  CLOSED_UNVERIFIED_TIMEOUT: { words: "Closed without a retest", kind: "wait" },
  REPORT_RETEST_TIMEOUT_CLOSED: { words: "Closed without a retest", kind: "wait" },
};

/** Says what stands behind the fix, so a configuration is never taken for a checked commit. */
const backing = (fix: Remediation) => (fix.commitSha ? (fix.verifiedBranchHeadSha || fix.githubSignatureVerified != null ? "Found on the release branch by GitHub" : "Not checked by the server") : "Not a commit, so GitHub did not check it");

export function FixesTab({ report, organizationId, fix, events }: { report: ReportItem; organizationId: string; fix: Remediation | null; events: AuditEvent[] | null }) {
  if (!fix) {
    return <StatePanel art={<Figure name="commit" width={260} />} title="No fix is linked yet.">{report.state === "ACCEPTED" ? "Link the commit that fixes it. The researcher is only asked to test it once it is live." : "A fix can be linked after the report is accepted."}</StatePanel>;
  }
  const attempts = [fix, ...(fix.attempts ?? []).filter((a) => a.id !== fix.id)];
  const tests = (events ?? []).filter((e) => TESTS[e.action]);
  const failed = tests.filter((e) => e.action === "RETEST_FAILED").length;
  return (
    <>
      {fix.status === "VERIFIED" && <Note kind="ok" title="This fix was tested again and holds." />}
      {fix.status !== "VERIFIED" && failed > 0 && <Note kind="wait" title={failed === 1 ? "One retest failed." : `${failed} retests failed.`}>What the tester saw is in the conversation.</Note>}
      <section className={`u-panel ${styles.stack}`} aria-labelledby="attempts-title">
        <h2 id="attempts-title">Remediation evidence</h2>
        <ol className={styles.attempts}>
          {attempts.map((a, i) => (
            <li key={a.id} data-state={a.status === "VERIFIED" ? "done" : i === 0 ? "now" : "past"}>
              {i === 0 ? (
                <><header><h3>Attempt {a.attemptNo}</h3><Status kind={kindOf(a.status)}>{STATUS[a.status] ?? a.status}</Status></header><Attempt report={report} organizationId={organizationId} fix={a} /></>
              ) : (
                <details>
                  <summary><b>Attempt {a.attemptNo}</b><span className="u-mono u-soft">{a.commitSha ? a.commitSha.slice(0, 7) : "Configuration"}</span><Status kind={kindOf(a.status)}>{STATUS[a.status] ?? a.status}</Status></summary>
                  <Attempt report={report} organizationId={organizationId} fix={a} />
                </details>
              )}
            </li>
          ))}
        </ol>
      </section>
      {tests.length > 0 && (
        <section className={`u-panel ${styles.stack}`} aria-labelledby="tests-title">
          <h2 id="tests-title">Retest history</h2>
          <table className={styles.tests}>
            <thead><tr><th scope="col">Result</th><th scope="col">Recorded by</th><th scope="col">When</th></tr></thead>
            <tbody>{tests.map((e) => <tr key={e.id}><td><Status kind={TESTS[e.action].kind}>{TESTS[e.action].words}</Status></td><td>{actorWords(e)}</td><td>{shortTime(e.timestamp)}</td></tr>)}</tbody>
          </table>
        </section>
      )}
    </>
  );
}
