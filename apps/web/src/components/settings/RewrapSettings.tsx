"use client";

import { useCallback, useEffect, useState } from "react";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { useKeySession } from "@/components/workspace/key-session";
import { createReportRewrapper } from "@/lib/openpgp-v6";
import { listPendingRewraps, rewrapOneReport, type PendingRewrap } from "@/lib/report-rewrap";
import styles from "./settings.module.css";
import { LoadingLine } from "@/components/ui/Loading";

type RowStatus = { state: "done" } | { state: "failed"; message: string } | { state: "working" };

/**
 * FR-3.8b: re-seals reports still readable only by an older set of keys. Runs entirely in this browser with the
 * defender's own unlocked key; the server receives ciphertext only and checks the inventory is complete.
 */
export function RewrapSettings({ organizationId, stale }: { organizationId: string; /** Changes when reports may have become stale in this session. */ stale: number }) {
  const key = useKeySession();
  const [pending, setPending] = useState<PendingRewrap[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Record<string, RowStatus>>({});

  const load = useCallback(
    () => listPendingRewraps(organizationId).then((rows) => ({ rows, error: null as string | null }), (err: unknown) => ({ rows: null, error: err instanceof Error ? err.message : "The list could not be loaded." })),
    [organizationId],
  );
  useEffect(() => {
    let live = true;
    void load().then((r) => { if (live) { setPending(r.rows); setError(r.error); } });
    return () => { live = false; };
  }, [load, stale]);

  const mine = (pending ?? []).filter((p) => p.callerCanRewrap);

  const run = async () => {
    if (busy || mine.length === 0) return;
    if (!key.unlocked) return key.askToUnlock();
    setBusy(true);
    setError(null);
    try {
      const rewrapper = await key.withKey((privateKeyArmored) => createReportRewrapper({ privateKeyArmored, passphrase: "" }));
      for (const report of mine) {
        setStatus((s) => ({ ...s, [report.reportId]: { state: "working" } }));
        try {
          await rewrapOneReport(organizationId, report.reportId, rewrapper);
          setStatus((s) => ({ ...s, [report.reportId]: { state: "done" } }));
        } catch (err) {
          setStatus((s) => ({ ...s, [report.reportId]: { state: "failed", message: err instanceof Error ? err.message : "Failed" } }));
        }
      }
      const next = await load();
      setPending(next.rows ?? pending);
      setError(next.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The reports could not be re-sealed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="u-stack">
      {error && <Note kind="bad" title="That did not work">{error}</Note>}
      {pending === null && !error && <LoadingLine>Checking your reports</LoadingLine>}
      {pending?.length === 0 && <Note kind="ok" title="Every report is sealed for the right people." />}
      {pending && pending.length > 0 && (
        <>
          <ul className={styles.rows}>
            {pending.map((p) => {
              const s = status[p.reportId];
              return (
                <li key={p.reportId}>
                  <span><span className="u-mono">{p.displayId ?? p.reportId.slice(0, 8)}</span><small>{p.programSlug}</small></span>
                  <span className="u-status" data-kind={s?.state === "failed" ? "bad" : s?.state === "working" ? undefined : "wait"}>{s?.state === "failed" ? "Failed" : s?.state === "working" ? "Re-sealing" : p.callerCanRewrap ? "Needs re-sealing" : "Needs someone else"}</span>
                  <small>{s?.state === "failed" ? s.message : p.callerCanRewrap ? "" : "Your key cannot open it. A defender who can must do this."}</small>
                </li>
              );
            })}
          </ul>
          {mine.length > 0 && <div><Button size="lg" icon={key.unlocked ? "lock" : "unlock"} disabled={busy} onClick={() => void run()}>{busy ? "Re-sealing" : key.unlocked ? `Re-seal ${mine.length} ${mine.length === 1 ? "report" : "reports"}` : "Unlock to re-seal"}</Button></div>}
        </>
      )}
    </div>
  );
}
