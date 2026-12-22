import { readApiError } from "@/lib/api-client";
import { stateWords } from "@/lib/report-words";

/** One row of GET /api/v1/notifications/inbox (FR-5.6): readable facts only, never report text. */
export interface InboxItem {
  id: string;
  organizationId: string;
  reportId: string | null;
  eventType: string;
  displayId: string | null;
  operationalLabel: string | null;
  fromState: string | null;
  toState: string | null;
  readAt: string | null;
  archivedAt: string | null;
  createdAt: string;
}
export type InboxBox = "inbox" | "archive";
export type InboxAction = "read" | "unread" | "archive" | "unarchive" | "delete" | "restore";
export interface InboxPage { items: InboxItem[]; hasMore: boolean; unread: number }

const BASE = "/api/v1/notifications/inbox";
const query = (params: Record<string, string | null | undefined>) => {
  const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => Boolean(e[1])));
  return q.size ? `?${q}` : "";
};

export async function loadInbox(orgId: string | null, box: InboxBox, before?: string): Promise<InboxPage> {
  const res = await fetch(`${BASE}${query({ orgId, box, before })}`, { credentials: "include" });
  if (!res.ok) throw new Error(await readApiError(res, "Your notifications could not be loaded"));
  const body = (await res.json()) as Partial<InboxPage>;
  return { items: Array.isArray(body.items) ? body.items : [], hasMore: body.hasMore === true, unread: Number(body.unread) || 0 };
}

export async function changeNotice(id: string, action: InboxAction): Promise<void> {
  const res = await fetch(`${BASE}/${encodeURIComponent(id)}/${action}`, { method: "POST", credentials: "include" });
  if (!res.ok) throw new Error(await readApiError(res, "The notification was not changed"));
}

export async function readAllNotices(orgId: string | null): Promise<void> {
  const res = await fetch(`${BASE}/read-all${query({ orgId })}`, { method: "POST", credentials: "include" });
  if (!res.ok) throw new Error(await readApiError(res, "The notifications were not marked as read"));
}

const EVENTS: Record<string, [title: (id: string) => string, text: string]> = {
  REPORT_SUBMITTED: [(id) => `${id} arrived`, "Read it and start triage."],
  REPORT_ASSIGNED: [(id) => `${id} is yours now`, "It was assigned to you."],
  RESEARCHER_MESSAGE: [(id) => `New message on ${id}`, "The researcher wrote to you."],
  TEAM_MESSAGE: [(id) => `New message on ${id}`, "The team wrote to you."],
  FILE_ADDED: [(id) => `New file on ${id}`, "It is sealed and ready to open."],
  SCORE_CHANGED: [(id) => `The score of ${id} changed`, "The reason is on the report."],
  CREDIT_REQUESTED: [(id) => `Credit asked for ${id}`, "The researcher would like to be thanked in public."],
  CREDIT_PUBLISHED: [(id) => `You are thanked for ${id}`, "Your name is on the program page."],
  CREDIT_DECLINED: [(id) => `No public thank you for ${id}`, "The program chose not to publish one."],
  INFO_TIMEOUT_CLOSED: [(id) => `${id} was closed`, "The question was not answered in time."],
  RETEST_TIMEOUT_CLOSED: [(id) => `${id} was closed`, "Nobody tested the fix in time."],
  SLA_TRIAGE_BREACHED: [(id) => `${id} missed its first reply`, "The deadline has passed."],
  SLA_REMEDIATION_BREACHED: [(id) => `${id} missed its fix deadline`, "The deadline has passed."],
};

/** What happened, in plain words. An event this page does not know yet still names its report. */
export function noticeWords(n: Pick<InboxItem, "eventType" | "displayId" | "toState">): { title: string; text: string } {
  const id = n.displayId || "A report";
  const known = EVENTS[n.eventType];
  if (known) return { title: known[0](id), text: known[1] };
  if (n.toState) return { title: `${id} moved on`, text: `${stateWords(n.toState)}.` };
  return { title: `${id} changed`, text: "Open it to see what is new." };
}

export const isLateNotice = (n: Pick<InboxItem, "eventType">) => /BREACHED|TIMEOUT/.test(n.eventType);
