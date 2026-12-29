import type { ReportItem } from "./types";
import { runningClocks, type ReportClock } from "@/lib/report-deadlines";
import { isClosed } from "@/lib/report-words";

export type Mover = "team" | "researcher" | "nobody";

const past = (iso: string | null | undefined, now: Date) => Boolean(iso) && new Date(iso as string).getTime() <= now.getTime();

/** Whose move a report is waiting for, and what that move is. */
export function nextStep(r: ReportItem, now: Date = new Date()): { mover: Mover; text: string } {
  const paused = r.capacityDeadlinePaused === true;
  switch (r.state) {
    case "NEW": return { mover: "team", text: "Read it and start triage" };
    case "TRIAGING": return { mover: "team", text: "Decide what happens next" };
    case "ACCEPTED": return { mover: "team", text: "Link a fix" };
    case "FIX_PROPOSED": return { mover: "team", text: "Say where the fix is running" };
    case "NEED_MORE_INFO":
      return !paused && past(r.infoTimeoutDue, now) ? { mover: "team", text: "No answer. Close it or keep waiting" } : { mover: "researcher", text: "Answer your question" };
    case "RETEST_PENDING":
      return !paused && past(r.retestTimeoutDue, now) ? { mover: "team", text: "No retest. Test it yourselves or close it" } : { mover: "researcher", text: "Test the fix" };
    default: return { mover: "nobody", text: "Closed" };
  }
}

/** The deadline that runs out first, or null when no clock is running. */
export function nextClock(r: ReportItem, now: Date = new Date()): ReportClock | null {
  return runningClocks(r, now).sort((a, b) => a.remainingMs - b.remainingMs)[0] ?? null;
}

export function sortByDeadline(reports: ReportItem[], now: Date = new Date()): ReportItem[] {
  const due = (r: ReportItem) => nextClock(r, now)?.remainingMs ?? Number.POSITIVE_INFINITY;
  return [...reports].sort((a, b) => (due(a) === due(b) ? (b.cvss ?? 0) - (a.cvss ?? 0) : due(a) - due(b)));
}

export function splitQueue(reports: ReportItem[], now: Date = new Date()) {
  const open = sortByDeadline(reports.filter((r) => !isClosed(r.state)), now);
  return {
    team: open.filter((r) => nextStep(r, now).mover === "team"),
    researcher: open.filter((r) => nextStep(r, now).mover === "researcher"),
    closed: reports.filter((r) => isClosed(r.state)),
  };
}

export function queueHeadline(teamCount: number, waitingCount: number): string {
  if (teamCount === 0) return waitingCount ? "Nothing needs you right now." : "No open reports.";
  if (teamCount === 1) return "One report needs you.";
  const words = ["", "", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
  return `${words[teamCount] ?? teamCount} reports need you.`;
}
