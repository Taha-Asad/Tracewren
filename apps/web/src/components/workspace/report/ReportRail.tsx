"use client";

import { useState, type ReactNode } from "react";
import { Select } from "@mantine/core";
import { routeHref } from "@/app/workspace/workspace-helpers";
import { Note, Severity, severityOf } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { isClosed, problemKind, shortTime } from "@/lib/report-words";
import { useKeySession } from "../key-session";
import type { ReportItem, TriageMemberItem } from "../types";
import type { WorkspaceData } from "../use-workspace";
import { assignReportDefenderApi } from "../workspace-actions";
import styles from "./report.module.css";

const Fact = ({ name, children }: { name: string; children: ReactNode }) => <div><dt>{name}</dt><dd>{children}</dd></div>;

function Assignment({ report, defenders, data, canWrite }: { report: ReportItem; defenders: TriageMemberItem[]; data: WorkspaceData; canWrite: boolean }) {
  const [assign, setAssign] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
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
  const people = defenders.map((d) => ({ value: d.userId, label: d.name })).filter((d, i, all) => all.findIndex((o) => o.value === d.value) === i);
  return (
    <>
      {canWrite && people.length > 0 ? <Select aria-label="Assigned to" w="100%" placeholder={report.assignedDefender || "Unassigned"} data={people} value={report.assignedDefenderId ?? null} onChange={(v) => void assignTo(v)} disabled={assign.busy} allowDeselect={false} /> : <>{report.assignedDefender || "Unassigned"}</>}
      {assign.error && <Note kind="bad" title="Not reassigned">{assign.error}</Note>}
    </>
  );
}

/** What is known about the report, on one surface: how serious, who has it, what it touches, who can open it. */
export function ReportRail({ report, data, canWrite, onScore }: { report: ReportItem; data: WorkspaceData; canWrite: boolean; onScore: () => void }) {
  const key = useKeySession();
  const score = report.cvss;
  const suggested = score !== null && !report.cvssAssessed;
  const first = data.reports.find((r) => r.uuid === report.duplicateOfReportId);
  return (
    <section className={`u-panel ${styles.facts}`} aria-label="Facts">
      <dl>
        <Fact name="Severity">
          {score === null ? <span className="u-soft">Nobody has scored it yet.</span> : <Severity level={severityOf(score)} score={score} />}
          {report.cvssVector && score !== null && <span className="u-mono u-soft u-break">{report.cvssVector}</span>}
          {suggested && <span className="u-soft">This is what the researcher suggested. Your team has not scored it yet.</span>}
          {!suggested && score !== null && report.cvssSuggested != null && report.cvssSuggested !== score && <span className="u-soft">The researcher suggested {report.cvssSuggested.toFixed(1)}.</span>}
          {canWrite && !isClosed(report.state) && <Button kind="quiet" onClick={onScore}>{score === null || suggested ? "Score it" : "Change the score"}</Button>}
        </Fact>
        <Fact name="Assigned"><Assignment report={report} defenders={data.people.filter((p) => !p.programSlug || p.programSlug === report.programSlug)} data={data} canWrite={canWrite} /></Fact>
        <Fact name="Asset">{report.targetAsset ? <span className="u-mono u-break">{report.targetAsset}</span> : <span className="u-soft">Not given</span>}</Fact>
        <Fact name="Kind of problem">{problemKind(report.operationalLabel)}</Fact>
        {report.duplicateOfReportId && <Fact name="Same as"><a className="u-link u-mono" href={routeHref({ report: first?.id ?? report.duplicateOfReportId })}>{first?.id ?? "The first report"}</a></Fact>}
        <Fact name="Encryption">
          <span>{key.unlocked ? "Opened on this device with your key" : "Sealed. Your key is locked"}</span>
          {key.fingerprint && <span className="u-mono u-soft u-break">{key.fingerprint.slice(0, 16).toUpperCase().replace(/(.{4})(?=.)/g, "$1 ")}</span>}
        </Fact>
        <Fact name="Last change">{shortTime(report.updatedAt) ?? <span className="u-soft">Not recorded</span>}</Fact>
      </dl>
    </section>
  );
}
