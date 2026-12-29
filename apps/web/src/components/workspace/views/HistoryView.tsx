"use client";

import { useCallback, useEffect, useState } from "react";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { shortTime } from "@/lib/report-words";
import { actionLabel, actorWords, checkChain, fetchAuditEvents, type AuditEvent, type ChainCheck } from "../audit-api";
import type { ReportItem } from "../types";
import { PageHead } from "./PageHead";
import styles from "./views.module.css";
import { Loading, LoadingLine } from "@/components/ui/Loading";

export function Chain({ events, reports, onOpen }: { events: AuditEvent[]; reports?: ReportItem[]; onOpen?: (id: string) => void }) {
  return (
    <ol className={styles.chain}>
      {events.map((e) => {
        const report = reports?.find((r) => r.uuid === e.reportId);
        return (
          <li key={e.id}>
            <i aria-hidden="true" />
            <span><b>{actionLabel(e.action)}</b><small>{actorWords(e)}, {shortTime(e.timestamp)}</small></span>
            <span>{report && onOpen && <button type="button" onClick={() => onOpen(report.id)}>{report.id}</button>}</span>
            <span className="u-mono u-soft" title={e.eventDigest}>{e.tenantSeqNo}. {e.eventDigest.slice(0, 10)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** SCR-12 / FR-8.5: the organization's hash-chained ledger, and a check that nothing in it was changed. */
export function HistoryView({ orgId, reports, onOpen }: { orgId: string; reports: ReportItem[]; onOpen: (id: string) => void }) {
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<ChainCheck | { failed: string } | "running" | null>(null);

  const load = useCallback(() => fetchAuditEvents(orgId).then((e) => ({ e, m: null as string | null }), (err: unknown) => ({ e: null, m: err instanceof Error ? err.message : "The history could not be loaded." })), [orgId]);
  const runCheck = useCallback(async () => {
    setCheck("running");
    setCheck(await checkChain(orgId).catch((err: unknown) => ({ failed: err instanceof Error ? err.message : "The history could not be checked." })));
  }, [orgId]);

  useEffect(() => {
    let live = true;
    void load().then(({ e, m }) => { if (live) { setEvents(e); setError(m); } });
    queueMicrotask(() => { if (live) void runCheck(); });
    return () => { live = false; };
  }, [load, runCheck]);

  const result = check && check !== "running" && !("failed" in check) ? check : null;
  return (
    <>
      <PageHead title="Audit history">Every action, linked to the one before it. It never holds report text.</PageHead>
      {result?.valid && <section className={styles.proof} role="status"><Icon name="check" /><div><h2>Nothing in the history has been changed.</h2><p>{result.eventsChecked} {result.eventsChecked === 1 ? "entry was" : "entries were"} checked against each other and our signatures.</p></div><Button kind="quiet" icon="retry" onClick={() => void runCheck()}>Check again</Button></section>}
      {result && !result.valid && <div className="u-gap"><Note kind="bad" title="The history does not add up" action={<Button kind="quiet" onClick={() => void runCheck()}>Check again</Button>}>An entry was changed, removed or is out of order. Keep a copy and look into it now. {result.errors[0]}</Note></div>}
      {check === "running" && <div className="u-panel u-gap"><LoadingLine>Checking every entry</LoadingLine></div>}
      {check && check !== "running" && "failed" in check && <div className="u-gap"><Note kind="wait" title="The history could not be checked" action={<Button kind="quiet" onClick={() => void runCheck()}>Try again</Button>}>{check.failed}</Note></div>}
      {error && <Note kind="bad" title="The history could not be loaded">{error}</Note>}
      {events === null && !error && <Loading>Opening the history</Loading>}
      {events?.length === 0 && <p className="u-panel">Nothing has happened yet.</p>}
      {events && events.length > 0 && <><Chain events={events} reports={reports} onOpen={onOpen} />{events.length === 100 && <p className="u-sm u-soft">Showing the latest 100 entries. The check covers all of them.</p>}</>}
    </>
  );
}
