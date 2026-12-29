import { orgRequest } from "@/lib/api-client";
import { BRAND } from "@/lib/brand";

/** One row of the tenant audit ledger, as GET /api/v1/audit/events returns it (no salts, no content). */
export interface AuditEvent {
  id: string;
  reportId: string | null;
  tenantSeqNo: string;
  actorType: string;
  /** The team member who did it; null for the researcher, a guest or the system. */
  actorName?: string | null;
  action: string;
  eventDigest: string;
  timestamp: string;
}
const WHO: Record<string, string> = { USER: "A team member", DEFENDER: "A defender", GUEST: "The researcher", HUNTER: "The researcher", SYSTEM: BRAND, TIMEOUT: "A deadline" };
export const actorWords = (e: AuditEvent) => e.actorName || WHO[e.actorType] || "Someone";

export interface ChainCheck { valid: boolean; eventsChecked: number; errors: string[] }

const ACTIONS: Record<string, string> = {
  REPORT_SUBMITTED: "Report arrived",
  REPORT_STATE_CHANGED: "Report moved to its next step",
  CANCEL_PROPOSED_FIX: "Fix cancelled",
  GUEST_COMMENT_POSTED: "The researcher wrote a message",
  CVSS_ASSESSED: "Severity scored",
  ATTACHMENT_COMMITTED: "Sealed file added",
  DISCUSSION_MESSAGE_POSTED: "Sealed message sent",
  REMEDIATION_PROPOSED: "Fix linked",
  REMEDIATION_UPDATED: "Fix evidence updated",
  REMEDIATION_DEPLOYED: "Fix went live",
  RETEST_FAILED: "Retest failed",
  VERIFIED_INTERNAL: "Fix verified by the team",
  VERIFIED_RESEARCHER: "Fix verified by the researcher",
  GUEST_TOKEN_ROTATED: "The researcher replaced their private link",
  ROTATE_GUEST_TOKEN: "The researcher replaced their private link",
  CLOSED_UNVERIFIED_TIMEOUT: "Closed without a retest",
  CLOSED_INCOMPLETE: "Closed without an answer",
  MARKED_DUPLICATE: "Marked as a duplicate",
  REJECTED_INVALID: "Closed as not a problem",
  REPORT_WITHDRAWN: "Withdrawn by the researcher",
  RISK_ACCEPTED: "Risk accepted",
  REOPEN_REGRESSION: "Reopened, the problem came back",
  REOPEN_SPAM_RECOVERY: "Restored from spam",
  REPORT_KEY_REWRAPPED: "Re-sealed for the current team",
  DEFENDER_OFFBOARDED: "Someone was removed from a program",
  PROGRAM_INVITATION_DISPATCHED: "Someone was invited to a program",
  RECOVERY_KEY_ROTATED: "Recovery key replaced",
  USER_KEY_REVOKED: "A personal key was revoked",
  SECURITY_TXT_PUBLISHED: "security.txt published",
  EMERGENCY_RESERVE_GRANTED: "Emergency storage added",
  WORKSPACE_PROVISIONED: "Workspace created",
  PROGRAM_CREATED: "Program opened",
  PROGRAM_UPDATED: "Program changed",
  PROGRAM_BANNER_SET: "Program banner set",
  PROGRAM_BANNER_REMOVED: "Program banner removed",
  PROGRAM_PAUSED: "Program paused",
  PROGRAM_RESUMED: "Program takes reports again",
  MEMBER_INVITED: "Someone was invited",
  MEMBER_ORG_ROLE_CHANGED: "Workspace role changed",
  MEMBER_PROGRAM_ROLE_CHANGED: "Program role changed",
  INVITATION_ACCEPTED: "An invitation was accepted",
  RESEARCHER_JOINED_PROGRAM: "A researcher joined a private program",
  REPORT_ASSIGNED: "Report assigned",
  REPORT_INFO_TIMEOUT_CLOSED: "Closed without an answer",
  REPORT_RETEST_TIMEOUT_CLOSED: "Closed without a retest",
  REPORT_SLA_TRIAGE_BREACHED: "The first reply is late",
  REPORT_SLA_REMEDIATION_BREACHED: "The fix is late",
  RESEARCHER_COMMENT_POSTED: "The researcher wrote a message",
  GUEST_CLARIFICATION_POSTED: "The researcher answered the question",
  RESEARCHER_CLARIFICATION_POSTED: "The researcher answered the question",
  RETEST_VERIFIED_RESEARCHER: "Fix verified by the researcher",
  ACKNOWLEDGMENT_REQUESTED: "The researcher asked for credit",
  ACKNOWLEDGMENT_PUBLISHED: "The researcher was thanked in public",
  ACKNOWLEDGMENT_DECLINED: "Public credit was declined",
};

export function actionLabel(action: string): string {
  if (ACTIONS[action]) return ACTIONS[action];
  const words = action.toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function isAuditEvent(value: unknown): value is AuditEvent {
  const v = value as AuditEvent;
  return !!v && typeof v.id === "string" && typeof v.action === "string" && typeof v.timestamp === "string";
}

export async function fetchAuditEvents(orgId: string, reportUuid?: string): Promise<AuditEvent[]> {
  const body = await orgRequest<unknown>(orgId, `/api/v1/audit/events?${reportUuid ? `reportId=${encodeURIComponent(reportUuid)}&` : ""}limit=100`, {}, "The history could not be loaded");
  if (!Array.isArray(body)) throw new Error("The history could not be loaded.");
  return body.filter(isAuditEvent);
}

export async function checkChain(orgId: string): Promise<ChainCheck> {
  const body = await orgRequest<Partial<ChainCheck>>(orgId, "/api/v1/audit/verify", {}, "The history could not be checked");
  // Anything but an explicit "valid" is a failure, never a pass.
  return { valid: body.valid === true, eventsChecked: Number(body.eventsChecked) || 0, errors: Array.isArray(body.errors) ? body.errors.map(String) : [] };
}
