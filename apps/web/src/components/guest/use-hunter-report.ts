"use client";

import { useCallback, useEffect, useState } from "react";
import { readApiError } from "@/lib/api-client";
import { sealAndUploadFile, type SealedFile } from "@/lib/attachments-client";
import { loadKeyring } from "@/lib/keyring";
import { useLive } from "@/lib/live";
import { DONE_WORDS, prepareAction, type ActionInput, type ResearcherAction, type ResearcherReport } from "./researcher-report";

/** A signed-in researcher's session with one of their own reports (G-01). The account proves who they are. */
export function useHunterReport(reportId: string) {
  const base = `/api/v1/hunter/reports/${encodeURIComponent(reportId)}`;
  const [report, setReport] = useState<ResearcherReport | null>(null);
  const [failure, setFailure] = useState<{ status: number; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const res = await fetch(base, { credentials: "include" }).catch(() => null);
    if (res?.ok) {
      setReport((await res.json()) as ResearcherReport);
      setFailure(null);
      return;
    }
    // A passing problem must not take away a report that is already on screen.
    setFailure({ status: res?.status ?? 0, message: res ? await readApiError(res, "Your report could not be opened") : "Check your connection and try again." });
  }, [base]);

  useEffect(() => {
    let live = true;
    queueMicrotask(() => { if (live) void refresh(); });
    return () => { live = false; };
  }, [refresh]);
  useLive(null, () => void refresh(), { enabled: report !== null, wants: (c) => !c.reportId || c.reportId === reportId });

  const post = (path: string, body: unknown) => fetch(`${base}/${path}`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const keyring = () => loadKeyring(`${base}/keyring`);

  const act = async (action: ResearcherAction, input: ActionInput = {}): Promise<boolean> => {
    if (!report) return false;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { payloadSha256: _computedByServer, ...body } = await prepareAction(report, keyring, input);
      const res = await post("actions", { action, stateVersion: report.stateVersion, remediationRecordId: input.remediationRecordId, ...body });
      if (!res.ok) throw new Error(await readApiError(res, "It was not accepted"));
      setNotice(DONE_WORDS[action]);
      await refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "It was not sent. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const listFiles = useCallback(async (): Promise<SealedFile[]> => {
    const res = await fetch(`${base}/attachments`, { credentials: "include" });
    if (!res.ok) throw new Error(await readApiError(res, "The files could not be listed"));
    return (await res.json()) as SealedFile[];
  }, [base]);
  const addFile = async (file: File) => {
    if (!report?.guestPublicKey) throw new Error("This report has no key of yours on file.");
    const { publicKeys } = await keyring();
    await sealAndUploadFile({ reserve: (b) => post("attachments/reserve", b), commit: (b) => post("attachments/commit", b) }, file, [...publicKeys, report.guestPublicKey]);
  };

  return { report, failure, error, notice, busy, refresh, act, listFiles, addFile };
}
