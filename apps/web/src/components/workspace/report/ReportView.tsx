"use client";

import { useEffect, useState } from "react";
import { Drawer, Select } from "@mantine/core";
import { EmptyDrawer } from "@/components/art/EmptyDrawer";
import { Note, Severity, severityOf, StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Track } from "@/components/ui/Track";
import { isClosed, shortDate, shortTime, stateWords, trackOf } from "@/lib/report-words";
import { useSealed } from "../key-session";
import { nextClock } from "../queue";
import type { Membership, UserProfile } from "../types";
import type { WorkspaceData } from "../use-workspace";
import { Chain } from "../views/HistoryView";
import { useNow } from "../views/QueueView";
import { assignReportDefenderApi } from "../workspace-actions";
import { CertificateCard, CreditCard } from "./ClosureCards";
import { NextStepCard } from "./NextStepCard";
import { ReportCvssRescore } from "./ReportCvssRescore";
import { ConversationTab } from "./tabs/ConversationTab";
import { FindingTab } from "./tabs/FindingTab";
import { FixesTab } from "./tabs/FixesTab";
import { useReportDetail } from "./use-report-detail";
import styles from "./report.module.css";

const TABS = [["finding", "Finding"], ["conversation", "Conversation"], ["fixes", "Fixes"], ["activity", "Activity"]] as const;
/** Tab names used in links before the redesign. */
const OLD_TABS: Record<string, string> = { discussions: "conversation", remediation: "fixes", audit: "activity" };

export interface ReportViewProps { reportId: string; tab: string | null; org: Membership; user: UserProfile; data: WorkspaceData; onTab: (tab: string) => void; onBack: () => void }

export function ReportView({ reportId, tab, org, user, data, onTab, onBack }: ReportViewProps) {
  const now = useNow();
  const report = data.reports.find((r) => r.id === reportId || r.reportId === reportId || r.uuid === reportId);
  const detail = useReportDetail(report?.uuid, org.organizationId);
  const [title, body] = useSealed([report?.title, report?.summary]);
  const [scoring, setScoring] = useState(false);
  const [assign, setAssign] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });

  const { loaded, reportsTotal, reports: { length: held }, findReport } = data;
  const lookFor = !report && loaded && held < reportsTotal ? reportId : null;
  const [looked, setLooked] = useState<string | null>(null);
  useEffect(() => {
    if (!lookFor) return;
    let live = true;
    void findReport(lookFor).finally(() => { if (live) setLooked(lookFor); });
    return () => { live = false; };
  }, [lookFor, findReport]);

  if (!report) {
    if (!data.loaded || (lookFor && looked !== lookFor)) return <p role="status" className="u-panel">Opening the report</p>;
    return <StatePanel as="h1" art={<EmptyDrawer width={340} />} title={`${reportId} is not in this workspace.`} actions={<Button onClick={onBack}>All reports</Button>}>It may belong to another workspace you are in, or you may not have access to it.</StatePanel>;
  }

  const canWrite = org.role !== "ORG_READONLY";
  const closed = isClosed(report.state);
  const score = report.cvss;
  const suggested = score !== null && !report.cvssAssessed;
  const failed = (detail.events ?? []).filter((e) => e.action === "RETEST_FAILED").length;
  const here = TABS.some(([id]) => id === tab) ? (tab as string) : OLD_TABS[tab ?? ""] ?? "finding";
  const clock = nextClock(report, now);
  const defenders = data.people.filter((p) => !p.programSlug || p.programSlug === report.programSlug);
  const changed = () => { void data.refresh(); void detail.refresh(); };

  const assignTo = async (userId: string | null) => {
    const person = defenders.find((d) => d.userId === userId);
    if (!person || !report.uuid) return;
    setAssign({ busy: true, error: null });
    try {
      await assignReportDefenderApi(report.uuid, { defenderId: person.userId, defenderEmail: person.email, defenderName: person.name });
      data.patchReport(report.uuid, { assignedDefender: person.name, assignedDefenderId: person.userId, assignedDefenderEmail: person.email });
      setAssign({ busy: false, error: null });
    } catch (err) {
      setAssign({ busy: false, error: err instanceof Error ? err.message : "Try again." });
    }
  };

  return (
    <>
      <div className={styles.back}><Button kind="plain" icon="back" onClick={onBack}>All reports</Button></div>
      <section className={styles.head}>
        <div className={styles.title}>
          <div>
            <h1>{title.text ?? (title.state === "opening" ? "Opening" : title.state === "unreadable" ? "Not sealed to your key" : "Sealed report")}</h1>
            <div className={styles.meta}><span className="u-mono">{report.id}</span><span>{report.programName || report.programSlug}</span><span>From {report.reporter}</span><span>Arrived {shortTime(report.createdAt)}</span>{clock && <span style={{ color: clock.overdue ? "var(--c-ember)" : undefined }}>{clock.text}</span>}</div>
          </div>
          <Severity level={severityOf(score)} score={score} suggested={suggested} />
        </div>
        <Track {...trackOf(report.state, failed)} notes={[shortDate(report.createdAt), null, detail.fix?.deployedVersion, null, closed ? stateWords(report.state) : null]} />
      </section>
      <div className={styles.tabs} role="tablist" aria-label="Report">{TABS.map(([id, label]) => <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={here === id} aria-controls="report-panel" onClick={() => onTab(id)}>{label}</button>)}</div>

      <div className={styles.cols}>
        <div id="report-panel" role="tabpanel" aria-labelledby={`tab-${here}`}>
          {here === "finding" && <FindingTab report={report} body={body} organizationId={org.organizationId} canWrite={canWrite} />}
          {here === "conversation" && <ConversationTab key={report.uuid} report={report} messages={detail.messages} failed={detail.messagesFailed} organizationId={org.organizationId} canWrite={canWrite} onSent={() => void detail.refresh()} />}
          {here === "fixes" && (!detail.loaded ? <p role="status" className="u-panel">Opening the fixes</p> : detail.fixFailed ? <Note kind="bad" title="The fix could not be loaded">We keep trying every minute.</Note> : <FixesTab report={report} fix={detail.fix} events={detail.events} />)}
          {here === "activity" && (detail.eventsError ? <Note kind="bad" title="The history could not be loaded">{detail.eventsError}</Note> : detail.events === null ? <p role="status" className="u-panel">Opening the history</p> : detail.events.length === 0 ? <p className="u-panel">Nothing has been recorded for this report yet.</p> : <Chain events={detail.events} />)}
        </div>
        <aside>
          <NextStepCard report={report} reports={data.reports} organizationId={org.organizationId} userName={user.fullName ?? ""} isOwner={org.role === "ORG_OWNER"} canWrite={canWrite} fix={detail.fix} onChanged={changed}
            onTransitioned={(r) => { data.patchReport(r.reportUuid, { state: r.toState, stateVersion: r.stateVersion }); changed(); }} />
          <section className={styles.quiet}>
            <h2>Severity</h2>
            {score === null ? <p className="u-sm u-soft">Nobody has scored it yet.</p> : <><Severity level={severityOf(score)} score={score} />{report.cvssVector && <span className="u-mono u-soft u-break">{report.cvssVector}</span>}</>}
            {suggested && <p className="u-sm u-soft">This is what the researcher suggested. Your team has not scored it yet.</p>}
            {!suggested && score !== null && report.cvssSuggested != null && report.cvssSuggested !== score && <p className="u-sm u-soft">The researcher suggested {report.cvssSuggested.toFixed(1)}.</p>}
            {canWrite && !closed && <Button kind="quiet" onClick={() => setScoring(true)}>{score === null || suggested ? "Score it" : "Change the score"}</Button>}
          </section>
          <section className={styles.quiet}>
            <h2>Who is on it</h2>
            {canWrite && defenders.length > 0 ? <Select aria-label="Assigned to" w="100%" placeholder={report.assignedDefender} data={defenders.map((d) => ({ value: d.userId, label: d.name })).filter((d, i, all) => all.findIndex((o) => o.value === d.value) === i)} value={report.assignedDefenderId ?? null} onChange={(v) => void assignTo(v)} disabled={assign.busy} allowDeselect={false} /> : <p>{report.assignedDefender}</p>}
            {assign.error && <Note kind="bad" title="Not reassigned">{assign.error}</Note>}
          </section>
          <CreditCard report={report} organizationId={org.organizationId} canDecide={org.role === "ORG_OWNER" || org.role === "ORG_ADMIN"} onDecided={changed} />
          {closed && report.uuid && <CertificateCard key={report.uuid} report={report} organizationId={org.organizationId} />}
          {report.duplicateOfReportId && <section className={styles.quiet}><h2>Same as</h2><ButtonLink kind="quiet" href={`/workspace?report=${encodeURIComponent(data.reports.find((r) => r.uuid === report.duplicateOfReportId)?.id ?? report.duplicateOfReportId)}`}>{data.reports.find((r) => r.uuid === report.duplicateOfReportId)?.id ?? "The first report"}</ButtonLink></section>}
        </aside>
      </div>
      <Drawer opened={scoring} onClose={() => setScoring(false)} position="right" size="lg" title="How serious is it?">
        {scoring && <ReportCvssRescore report={report} organizationId={org.organizationId} onRescored={(r) => { data.patchReport(r.reportUuid, { cvss: r.baseScore, cvssVector: r.vector, cvssScored: true, cvssAssessed: true }); changed(); }} />}
      </Drawer>
    </>
  );
}
