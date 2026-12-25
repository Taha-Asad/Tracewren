"use client";

import { useEffect, useState } from "react";
import { routeHref } from "@/app/workspace/workspace-helpers";
import { Figure } from "@/components/figures/Figure";
import { Note, Severity, severityOf, StatePanel, type SeverityName } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { shortTime } from "@/lib/report-words";
import { actionLabel, fetchAuditEvents, type AuditEvent } from "../audit-api";
import { useSealed } from "../key-session";
import { nextClock, nextStep, splitQueue } from "../queue";
import { countQueue } from "../queue-filter";
import { useNow } from "../use-now";
import type { WorkspaceData } from "../use-workspace";
import { PageHead } from "./PageHead";
import { ReportLink, titleWords } from "./ReportLink";
import styles from "./overview.module.css";
import { Loading } from "@/components/ui/Loading";

const LEVELS: SeverityName[] = ["Critical", "High", "Medium", "Low", "Unscored"];

function useRecent(orgId: string, version: unknown) {
  const [recent, setRecent] = useState<{ events: AuditEvent[] | null; error: string | null }>({ events: null, error: null });
  useEffect(() => {
    let live = true;
    fetchAuditEvents(orgId).then((events) => { if (live) setRecent({ events, error: null }); }, (err: unknown) => { if (live) setRecent({ events: null, error: err instanceof Error ? err.message : "Try again later." }); });
    return () => { live = false; };
  }, [orgId, version]);
  return recent;
}

/** The state of the work on one page. Every number is counted from the workspace's own reports and opens them. */
export function OverviewView({ orgId, data, onOpen, onGo }: { orgId: string; data: WorkspaceData; onOpen: (id: string) => void; onGo: (href: string) => void }) {
  const now = useNow();
  const next = splitQueue(data.reports, now).team.slice(0, 6);
  const titles = useSealed(next.map((r) => r.title));
  const recent = useRecent(orgId, data.reports);
  if (!data.loaded) return <Loading>Opening the overview</Loading>;
  if (data.reportsFailed) return <StatePanel as="h1" art={<Figure name="offline" width={260} />} title="The overview could not be loaded." actions={<Button onClick={() => void data.refresh()}>Try again</Button>}>Your reports are safe. We will also keep trying every minute.</StatePanel>;

  const n = countQueue(data.reports, now);
  const figures = [
    { label: "Open reports", value: n.open, href: routeHref({}) },
    { label: "Critical or high", value: n.severe, href: routeHref({ focus: "severe" }) },
    { label: "In triage", value: n.triage, href: routeHref({ focus: "triage" }) },
    { label: "Waiting on retest", value: n.retest, href: routeHref({ focus: "retest" }) },
    { label: "Overdue", value: n.late, href: routeHref({ focus: "late" }), late: n.late > 0 },
  ];
  const go = (href: string) => (e: React.MouseEvent) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onGo(href); };

  return (
    <>
      <PageHead title="Overview">{n.late > 0 ? `${n.late} ${n.late === 1 ? "report is" : "reports are"} past a deadline.` : n.team > 0 ? `${n.team} ${n.team === 1 ? "report needs" : "reports need"} your team. Nothing is overdue.` : "Nothing needs your team right now."}</PageHead>
      <ul className={styles.figures}>
        {figures.map((f) => <li key={f.label} data-late={f.late ? "" : undefined}><a href={f.href} onClick={go(f.href)}><span>{f.label}</span><b>{f.value}</b></a></li>)}
      </ul>
      <div className={styles.cols}>
        <section aria-labelledby="next-title" className={styles.next}>
          <header><h2 id="next-title">Needs your team next</h2><a className="u-link" href={routeHref({})} onClick={go(routeHref({}))}>All reports</a></header>
          {next.length === 0 ? <p className="u-soft">No report is waiting for your team.{n.open > 0 && " The open ones wait on the researcher."}</p> : (
            <ol>
              {next.map((r, i) => {
                const clock = nextClock(r, now);
                return (
                  <li key={r.uuid ?? r.id}>
                    <div><ReportLink id={r.id} onOpen={onOpen}>{titleWords(titles[i])}</ReportLink><small><span className="u-mono">{r.id}</span> {nextStep(r, now).text}</small></div>
                    <Severity level={severityOf(r.cvss)} score={r.cvss} />
                    <span className={styles.due} data-late={clock?.overdue ? "" : undefined}>{r.capacityDeadlinePaused ? "Paused" : clock?.text ?? "No deadline"}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
        <div className={styles.side}>
          <section aria-labelledby="levels-title">
            <h2 id="levels-title">Open by severity</h2>
            {n.open === 0 ? <p className="u-soft">No open reports.</p> : <ul className={styles.levels}>{LEVELS.map((l) => <li key={l}><Severity level={l} /><i aria-hidden="true"><i data-level={l} style={{ transform: `scaleX(${n.levels[l] / n.open})` }} /></i><b>{n.levels[l]}</b></li>)}</ul>}
          </section>
          <section aria-labelledby="recent-title">
            <h2 id="recent-title">Recent activity</h2>
            {recent.error ? <Note kind="wait" title="The activity could not be loaded">{recent.error}</Note> : recent.events === null ? <p role="status" className="u-soft">Opening the activity</p> : recent.events.length === 0 ? <p className="u-soft">Nothing has been recorded yet.</p> : (
              <ol className={styles.recent}>
                {recent.events.slice(0, 6).map((e) => {
                  const report = data.reports.find((r) => r.uuid === e.reportId);
                  return <li key={e.id}><span>{actionLabel(e.action)}{report && <> <ReportLink className="u-mono" id={report.id} onOpen={onOpen}>{report.id}</ReportLink></>}</span><small>{e.actorName ? `${e.actorName}, ` : ""}{shortTime(e.timestamp)}</small></li>;
                })}
              </ol>
            )}
            <a className="u-link" href={routeHref({ view: "history" })} onClick={go(routeHref({ view: "history" }))}>Audit history</a>
          </section>
        </div>
      </div>
    </>
  );
}
