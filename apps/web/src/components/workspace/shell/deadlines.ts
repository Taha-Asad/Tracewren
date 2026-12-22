import type { DeadlineLine } from "@/components/inbox/InboxDrawer";
import { runningClocks } from "@/lib/report-deadlines";
import type { ReportItem } from "../types";

/** Deadlines missed or close, nearest first. Worked out from the open reports, so they stay until the work is done. */
export function deadlinesFor(reports: ReportItem[], now: Date = new Date()): DeadlineLine[] {
  return reports
    .flatMap((r) => {
      const clock = runningClocks(r, now).filter((c) => c.overdue || c.dueSoon).sort((a, b) => a.remainingMs - b.remainingMs)[0];
      return clock ? [{ reportId: r.id, late: clock.overdue, title: `${r.id} ${clock.overdue ? "missed a deadline" : "is due soon"}`, text: clock.text, left: clock.remainingMs }] : [];
    })
    .sort((a, b) => a.left - b.left)
    .map(({ left: _left, ...line }) => line);
}
