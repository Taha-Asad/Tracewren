import type { ReportItem } from "@/components/workspace/types";

export interface ReportClock {
  kind: "triage" | "fix" | "clarification" | "retest";
  label: string;
  dueAt: string;
  /** Milliseconds left; negative once overdue. */
  remainingMs: number;
  overdue: boolean;
  /** Less than a day left. */
  dueSoon: boolean;
  text: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** "3d 4h", "5h 10m", "12m": the largest two units, never negative. */
export function formatDuration(ms: number): string {
  const abs = Math.max(0, Math.abs(ms));
  const days = Math.floor(abs / DAY_MS);
  const hours = Math.floor((abs % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((abs % HOUR_MS) / 60_000);
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${Math.max(minutes, 1)}m`;
}

function clock(kind: ReportClock["kind"], label: string, dueAt: string | null | undefined, now: Date): ReportClock | null {
  if (!dueAt) return null;
  const due = new Date(dueAt).getTime();
  if (Number.isNaN(due)) return null;
  const remainingMs = due - now.getTime();
  const overdue = remainingMs <= 0;
  return {
    kind,
    label,
    dueAt,
    remainingMs,
    overdue,
    dueSoon: !overdue && remainingMs < DAY_MS,
    text: overdue ? `${label} overdue by ${formatDuration(remainingMs)}` : `${label} due in ${formatDuration(remainingMs)}`,
  };
}

/**
 * The clocks that are running for a report in its current state (FR-5.4 triage/fix SLAs,
 * FR-7.5 clarification window, FR-7.4 retest window). Stopped clocks are not shown.
 */
export function runningClocks(
  report: Pick<ReportItem, "state" | "slaTriageDue" | "slaRemediationDue" | "infoTimeoutDue" | "retestTimeoutDue">,
  now: Date = new Date(),
): ReportClock[] {
  const state = report.state ?? "";
  const clocks: Array<ReportClock | null> = [];
  if (state === "NEW" || state === "TRIAGING") clocks.push(clock("triage", "Triage", report.slaTriageDue, now));
  if (state === "ACCEPTED" || state === "FIX_PROPOSED" || state === "RETEST_PENDING") {
    clocks.push(clock("fix", "Fix", report.slaRemediationDue, now));
  }
  if (state === "NEED_MORE_INFO") clocks.push(clock("clarification", "Researcher reply", report.infoTimeoutDue, now));
  if (state === "RETEST_PENDING") clocks.push(clock("retest", "Retest", report.retestTimeoutDue, now));
  return clocks.filter((c): c is ReportClock => c !== null);
}
