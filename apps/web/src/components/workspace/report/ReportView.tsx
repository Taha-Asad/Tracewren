"use client";

import { useEffect, useState } from "react";
import { Drawer } from "@mantine/core";
import { Figure } from "@/components/figures/Figure";
import { Note, Severity, severityOf, StatePanel } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Track } from "@/components/ui/Track";
import { isClosed, shortDate, shortTime, stateWords, trackOf } from "@/lib/report-words";
import { useSealed } from "../key-session";
import { nextClock } from "../queue";
import type { Membership, UserProfile } from "../types";
import { useNow } from "../use-now";
import type { WorkspaceData } from "../use-workspace";
import { Chain } from "../views/HistoryView";
import { titleWords } from "../views/ReportLink";
import { CertificateCard, CreditCard } from "./ClosureCards";
import { NextStepCard } from "./NextStepCard";
import { ReportCvssRescore } from "./ReportCvssRescore";
import { ReportRail } from "./ReportRail";
import { REPORT_TABS, ReportTabs } from "./ReportTabs";
import { ConversationTab } from "./tabs/ConversationTab";
import { FindingTab } from "./tabs/FindingTab";
import { FixesTab } from "./tabs/FixesTab";
import { useReportDetail } from "./use-report-detail";
import styles from "./report.module.css";
import { Loading } from "@/components/ui/Loading";

/** Tab names used in links before the redesign. */
const OLD_TABS: Record<string, string> = { discussions: "conversation", remediation: "fixes", audit: "activity" };

export interface ReportViewProps { reportId: string; tab: string | null; org: Membership; user: UserProfile; data: WorkspaceData; onTab: (tab: string) => void; onBack: () => void }

export function ReportView({ reportId, tab, org, user, data, onTab, onBack }: ReportViewProps) {
  const now = useNow();
  const report = data.reports.find((r) => r.id === reportId || r.reportId === reportId || r.uuid === reportId);
  const detail = useReportDetail(report?.uuid, org.organizationId);
  const [title, body] = useSealed([report?.title, report?.summary]);
  const [scoring, setScoring] = useState(false);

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
    if (!data.loaded || (lookFor && looked !== lookFor)) return <Loading>Opening the report</Loading>;
    return <StatePanel as="h1" art={<Figure name="empty" width={260} />} title={`${reportId} is not in this workspace.`} actions={<Button onClick={onBack}>All reports</Button>}>It may belong to another workspace you are in, or you may not have access to it.</StatePanel>;
  }

  const canWrite = org.role !== "ORG_READONLY";
  const closed = isClosed(report.state);
  const score = report.cvss;
  const suggested = score !== null && !report.cvssAssessed;
  const failed = (detail.events ?? []).filter((e) => e.action === "RETEST_FAILED").length;
  const here = REPORT_TABS.some(([id]) => id === tab) ? (tab as string) : OLD_TABS[tab ?? ""] ?? "finding";
  const clock = nextClock(report, now);
  const changed = () => { void data.refresh(); void detail.refresh(); };

  return (
    <>
      <div className={styles.back}><Button kind="plain" icon="back" onClick={onBack}>All reports</Button></div>
      <header className={styles.head}>
        <div className={styles.title}>
          <h1>{titleWords(title)}</h1>
          <p className={styles.meta}><span className="u-mono">{report.id}</span><span>{report.programName || report.programSlug}</span><span>From {report.reporter}</span><span>Arrived {shortTime(report.createdAt) ?? "on an unknown date"}</span></p>
        </div>
        <div className={styles.standing}>
          <strong>{stateWords(report.state)}</strong>
          <Severity level={severityOf(score)} score={score} suggested={suggested} />
          {clock && <span className={styles.clock} data-late={clock.overdue ? "" : undefined} data-soon={clock.dueSoon ? "" : undefined}><Icon name={clock.overdue ? "warn" : "clock"} size={16} />{clock.text}</span>}
        </div>
        <Track {...trackOf(report.state, failed)} notes={[shortDate(report.createdAt), null, detail.fix?.deployedVersion, null, closed ? stateWords(report.state) : null]} />
      </header>
      <ReportTabs here={here} onTab={onTab} />

      <div className={styles.cols}>
        <div id="report-panel" role="tabpanel" aria-labelledby={`tab-${here}`}>
          {here === "finding" && <FindingTab report={report} body={body} organizationId={org.organizationId} canWrite={canWrite} />}
          {here === "conversation" && <ConversationTab key={report.uuid} report={report} messages={detail.messages} failed={detail.messagesFailed} organizationId={org.organizationId} canWrite={canWrite} onSent={() => void detail.refresh()} />}
          {here === "fixes" && (!detail.loaded ? <Loading>Opening the fixes</Loading> : detail.fixFailed ? <Note kind="bad" title="The fix could not be loaded">We keep trying every minute.</Note> : <FixesTab report={report} organizationId={org.organizationId} fix={detail.fix} events={detail.events} />)}
          {here === "activity" && (detail.eventsError ? <Note kind="bad" title="The history could not be loaded">{detail.eventsError}</Note> : detail.events === null ? <Loading>Opening the history</Loading> : detail.events.length === 0 ? <p className="u-panel">Nothing has been recorded for this report yet.</p> : <Chain events={detail.events} />)}
        </div>
        <aside aria-label="About this report">
          <NextStepCard report={report} reports={data.reports} organizationId={org.organizationId} userName={user.fullName ?? ""} isOwner={org.role === "ORG_OWNER"} canWrite={canWrite} fix={detail.fix} onChanged={changed}
            onTransitioned={(r) => { data.patchReport(r.reportUuid, { state: r.toState, stateVersion: r.stateVersion }); changed(); }} />
          <ReportRail report={report} data={data} canWrite={canWrite} onScore={() => setScoring(true)} />
          <CreditCard report={report} organizationId={org.organizationId} canDecide={org.role === "ORG_OWNER" || org.role === "ORG_ADMIN"} onDecided={changed} />
          {closed && report.uuid && <CertificateCard key={report.uuid} report={report} organizationId={org.organizationId} />}
        </aside>
      </div>
      <Drawer opened={scoring} onClose={() => setScoring(false)} position="right" size="lg" title="Score this report">
        {scoring && <ReportCvssRescore report={report} organizationId={org.organizationId} onRescored={(r) => { data.patchReport(r.reportUuid, { cvss: r.baseScore, cvssVector: r.vector, cvssScored: true, cvssAssessed: true }); changed(); }} />}
      </Drawer>
    </>
  );
}
