import type { ReportItem } from "../types";
import { nextStep } from "../queue";
import { runningClocks } from "@/lib/report-deadlines";

/**
 * FR-5.6 asks for a server inbox, which does not exist yet. Until it does, notices are worked out from the open
 * reports, and what a person did with them is kept in this browser. They carry Class A facts only.
 */
export interface Notice {
  id: string;
  reportId: string;
  kind: "late" | "soon" | "move";
  title: string;
  text: string;
}
export type NoticeMark = "read" | "archived" | "deleted";
export type NoticeMarks = Record<string, NoticeMark>;

export function noticesFor(reports: ReportItem[], now: Date = new Date()): Notice[] {
  const out: Notice[] = [];
  for (const r of reports) {
    const base = `${r.uuid ?? r.id}:${r.state}`;
    const clocks = runningClocks(r, now);
    const late = clocks.find((c) => c.overdue);
    const soon = clocks.find((c) => c.dueSoon);
    if (late) out.push({ id: `${base}:late:${late.kind}`, reportId: r.id, kind: "late", title: `${r.id} missed a deadline`, text: late.text });
    else if (soon) out.push({ id: `${base}:soon:${soon.kind}`, reportId: r.id, kind: "soon", title: `${r.id} is due soon`, text: soon.text });
    const step = nextStep(r, now);
    if (step.mover === "team") out.push({ id: `${base}:move`, reportId: r.id, kind: "move", title: r.state === "NEW" ? `${r.id} arrived` : `${r.id} is waiting for your team`, text: step.text });
  }
  const order = { late: 0, soon: 1, move: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

const keyFor = (orgId: string, userId: string) => `bbt_notices_${orgId}_${userId}`;

export function loadMarks(orgId: string, userId: string): NoticeMarks {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(keyFor(orgId, userId)) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => v === "read" || v === "archived" || v === "deleted")) as NoticeMarks;
  } catch {
    return {};
  }
}

/** Keeps marks for notices that still exist, so the record cannot grow for ever. */
export function saveMarks(orgId: string, userId: string, marks: NoticeMarks, current: Notice[]): void {
  const live = new Set(current.map((n) => n.id));
  try {
    window.localStorage.setItem(keyFor(orgId, userId), JSON.stringify(Object.fromEntries(Object.entries(marks).filter(([id]) => live.has(id)))));
  } catch {
    // Storage is full or blocked: the marks still hold for this visit.
  }
}
