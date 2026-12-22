"use client";

import { Severity, severityOf } from "@/components/ui/Bits";
import { Icon } from "@/components/ui/Icon";
import { MiniTrack } from "@/components/ui/Track";
import { problemKind, shortDate, stateWords, trackOf } from "@/lib/report-words";
import type { SealedText } from "../key-session";
import { nextClock, nextStep } from "../queue";
import { assignedTo, type Sort, type SortKey } from "../queue-filter";
import type { ReportItem } from "../types";
import { ReportLink, titleWords } from "./ReportLink";
import styles from "./queue.module.css";

export interface QueueGroup { title: string; total: number; rows: ReportItem[] }
export interface QueueTableProps {
  groups: QueueGroup[];
  titleOf: (r: ReportItem) => SealedText;
  now: Date;
  sort: Sort | null;
  onSort: (key: SortKey) => void;
  onOpen: (id: string) => void;
}

const COLUMNS: Array<{ label: string; sort?: SortKey }> = [
  { label: "ID", sort: "id" }, { label: "Report" }, { label: "Asset" }, { label: "Severity", sort: "severity" }, { label: "State" }, { label: "Assigned" }, { label: "Submitted", sort: "submitted" }, { label: "Deadline", sort: "deadline" },
];

function Deadline({ report, now }: { report: ReportItem; now: Date }) {
  if (report.capacityDeadlinePaused) return <>Paused, storage is full</>;
  const clock = nextClock(report, now);
  if (!clock) return <span className="u-soft">None</span>;
  return <span className={styles.due} data-late={clock.overdue ? "" : undefined} data-soon={clock.dueSoon ? "" : undefined}>{(clock.overdue || clock.dueSoon) && <Icon name={clock.overdue ? "warn" : "clock"} size={16} />}<span>{clock.text}</span></span>;
}

/** One table for every report, grouped by who has to act. On a phone each row becomes a short block. */
export function QueueTable({ groups, titleOf, now, sort, onSort, onOpen }: QueueTableProps) {
  return (
    <div className={styles.frame}>
      {/* The roles are written out because the narrow layout changes how rows and cells are displayed. */}
      <table role="table" className={styles.table}>
        <caption className="u-sr">Reports, grouped by who has to act next</caption>
        <thead role="rowgroup">
          <tr role="row">
            {COLUMNS.map(({ label, sort: key }) => (
              <th key={label} role="columnheader" scope="col" aria-sort={key && sort?.key === key ? (sort.down ? "descending" : "ascending") : undefined}>
                {key ? <button type="button" onClick={() => onSort(key)}>{label}<Icon name={sort?.key === key ? (sort.down ? "downArrow" : "up") : "sort"} size={14} /></button> : label}
              </th>
            ))}
          </tr>
        </thead>
        {groups.filter((g) => g.rows.length > 0).map((g) => (
          <tbody key={g.title} role="rowgroup">
            <tr role="row" className={styles.group}><th role="rowheader" scope="rowgroup" colSpan={COLUMNS.length}>{g.title} <span>{g.total}</span></th></tr>
            {g.rows.map((r) => {
              const step = nextStep(r, now);
              return (
                <tr key={r.uuid ?? r.id} role="row" className={styles.row}>
                  <td role="cell" className={`u-mono ${styles.id}`}>{r.id}</td>
                  <td role="cell" className={styles.report}><ReportLink id={r.id} onOpen={onOpen}><b>{titleWords(titleOf(r))}</b></ReportLink><small>{problemKind(r.operationalLabel)}, {r.programName || r.programSlug}</small></td>
                  <td role="cell" className={styles.asset} data-label="Asset">{r.targetAsset ? <span className="u-mono u-break">{r.targetAsset.replace(/^https?:\/\//, "")}</span> : <span className="u-soft">Not given</span>}</td>
                  <td role="cell" className={styles.sev}><Severity level={severityOf(r.cvss)} score={r.cvss} suggested={!r.cvssAssessed && r.cvss !== null} /></td>
                  <td role="cell" className={styles.state}><span><MiniTrack {...trackOf(r.state)} />{stateWords(r.state)}</span>{step.mover === "team" && <small>{step.text}</small>}</td>
                  <td role="cell" data-label="Assigned">{assignedTo(r) === "Unassigned" ? <span className="u-soft">Unassigned</span> : assignedTo(r)}</td>
                  <td role="cell" data-label="Submitted">{shortDate(r.createdAt) ?? <span className="u-soft">Not recorded</span>}</td>
                  <td role="cell" data-label="Deadline"><Deadline report={r} now={now} /></td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}
