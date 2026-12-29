import type { QueueFocus } from "@/app/workspace/workspace-helpers";
import { severityOf } from "@/components/ui/Bits";
import { isClosed, problemKind, stateWords } from "@/lib/report-words";
import { nextClock, nextStep } from "./queue";
import type { ReportItem } from "./types";

export type Show = "open" | "closed" | "all";
export interface QueueFilter {
  show: Show;
  search: string;
  /** A severity name, or "severe" for critical and high together. */
  severity: string | null;
  /** A lifecycle state. */
  state: string | null;
  /** The name shown under Assigned. */
  assigned: string | null;
  program: string | null;
  lateOnly: boolean;
}
export const NO_FILTER: QueueFilter = { show: "open", search: "", severity: null, state: null, assigned: null, program: null, lateOnly: false };

export const assignedTo = (r: ReportItem) => r.assignedDefender || "Unassigned";
const isSevere = (r: ReportItem) => (r.cvss ?? 0) >= 7;
const isLate = (r: ReportItem, now: Date) => !r.capacityDeadlinePaused && Boolean(nextClock(r, now)?.overdue);

/** The filter a figure on the overview opens the queue with. */
export function filterForFocus(focus?: QueueFocus): QueueFilter {
  switch (focus) {
    case "severe": return { ...NO_FILTER, severity: "severe" };
    case "triage": return { ...NO_FILTER, state: "PENDING_TRIAGE" };
    case "retest": return { ...NO_FILTER, state: "RETEST_PENDING" };
    case "late": return { ...NO_FILTER, lateOnly: true };
    default: return NO_FILTER;
  }
}

const inTriage = (r: ReportItem) => r.state === "NEW" || r.state === "TRIAGING";

/** `titleOf` returns the opened title, or nothing while the report is sealed: a sealed title cannot be searched. */
export function filterQueue(reports: ReportItem[], f: QueueFilter, titleOf: (r: ReportItem) => string | null | undefined, now: Date): ReportItem[] {
  const words = f.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return reports.filter((r) => {
    if (f.show !== "all" && isClosed(r.state) !== (f.show === "closed")) return false;
    if (f.severity && (f.severity === "severe" ? !isSevere(r) : severityOf(r.cvss) !== f.severity)) return false;
    if (f.state && (f.state === "PENDING_TRIAGE" ? !inTriage(r) : r.state !== f.state)) return false;
    if (f.assigned && assignedTo(r) !== f.assigned) return false;
    if (f.program && r.programSlug !== f.program) return false;
    if (f.lateOnly && !isLate(r, now)) return false;
    if (words.length === 0) return true;
    const text = [r.id, titleOf(r), r.targetAsset, r.programName, r.programSlug, r.reporter, assignedTo(r), stateWords(r.state), problemKind(r.operationalLabel)].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export type SortKey = "id" | "severity" | "submitted" | "deadline";
export interface Sort { key: SortKey; down: boolean }

const time = (iso?: string | null) => { const t = iso ? new Date(iso).getTime() : NaN; return Number.isNaN(t) ? null : t; };

/** Reports without a value always go last, whichever way the column is sorted. */
export function sortQueue(reports: ReportItem[], sort: Sort | null, now: Date): ReportItem[] {
  if (!sort) return reports;
  const value = (r: ReportItem): number | string | null =>
    sort.key === "id" ? r.id : sort.key === "severity" ? r.cvss : sort.key === "submitted" ? time(r.createdAt) : nextClock(r, now)?.remainingMs ?? null;
  return [...reports].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    const order = typeof x === "string" ? x.localeCompare(String(y), "en", { numeric: true }) : x - (y as number);
    return sort.down ? -order : order;
  });
}

/** The overview's figures. Every one is counted from the reports themselves. */
export function countQueue(reports: ReportItem[], now: Date) {
  const open = reports.filter((r) => !isClosed(r.state));
  const levels = { Critical: 0, High: 0, Medium: 0, Low: 0, Unscored: 0 };
  for (const r of open) levels[severityOf(r.cvss)] += 1;
  return {
    open: open.length,
    severe: open.filter(isSevere).length,
    triage: open.filter(inTriage).length,
    retest: open.filter((r) => r.state === "RETEST_PENDING").length,
    late: open.filter((r) => isLate(r, now)).length,
    team: open.filter((r) => nextStep(r, now).mover === "team").length,
    levels,
  };
}
