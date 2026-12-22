import { stateWords } from "@/lib/report-words";
import type { ReportItem } from "../types";

/**
 * Triage decisions the desk offers, mirroring the server's lifecycle rules (apps/api report-fsm.ts).
 * The server stays authoritative: this only decides which buttons to show and what each one asks for.
 */
export type TriageActionId =
  | "START_TRIAGE"
  | "ACCEPT"
  | "NEED_MORE_INFO"
  | "REJECT_INVALID"
  | "REJECT_SPAM"
  | "DUPLICATE"
  | "RISK_ACCEPT"
  | "REOPEN"
  | "CLOSE_INCOMPLETE"
  | "CLOSE_UNVERIFIED";

export interface TriageAction {
  id: TriageActionId;
  label: string;
  targetState: string;
  tone: "primary" | "neutral" | "danger";
  /** Shown above the form so the defender knows what the decision does. */
  explanation: string;
  needsRejectionCode?: boolean;
  /** Encrypted note: audience and whether it is required. */
  note?: { audience: "researcher" | "internal"; required: boolean; label: string; field: NoteField };
  needsCanonicalReport?: boolean;
  needsReviewDate?: boolean;
  needsStepUp?: boolean;
}

export type NoteField = "rejectionReasonCiphertext" | "riskRationaleCiphertext" | "auditJustificationCiphertext";

export const REJECTION_CODES = [
  { value: "OUT_OF_SCOPE", label: "Out of scope" },
  { value: "NON_REPRODUCIBLE", label: "Could not reproduce" },
] as const;

const REOPENABLE = new Set([
  "VERIFIED_RESEARCHER",
  "VERIFIED_INTERNAL",
  "CLOSED_UNVERIFIED_TIMEOUT",
  "CLOSED_INCOMPLETE",
  "RISK_ACCEPTED",
  "REJECTED_INVALID",
  "DUPLICATE",
  "REJECTED_SPAM",
]);

const START_TRIAGE: TriageAction = {
  id: "START_TRIAGE",
  label: "Start triage",
  targetState: "TRIAGING",
  tone: "primary",
  explanation: "Tells the researcher someone is reading it. You can then accept it, ask a question or close it.",
};
const ACCEPT: TriageAction = {
  id: "ACCEPT",
  label: "Accept",
  targetState: "ACCEPTED",
  tone: "primary",
  explanation: "Confirms the problem is real. The deadline for a fix starts now and follows the severity.",
};
const NEED_MORE_INFO: TriageAction = {
  id: "NEED_MORE_INFO",
  label: "Ask for more information",
  targetState: "NEED_MORE_INFO",
  tone: "neutral",
  explanation:
    "Write your question in the conversation first. The researcher then has 14 days to answer.",
};
const REJECT_INVALID: TriageAction = {
  id: "REJECT_INVALID",
  label: "Reject as invalid",
  targetState: "REJECTED_INVALID",
  tone: "danger",
  explanation: "Closes the report. The researcher can read your reason; it is encrypted in this browser.",
  needsRejectionCode: true,
  note: { audience: "researcher", required: true, label: "Reason for the researcher", field: "rejectionReasonCiphertext" },
};
const REJECT_SPAM: TriageAction = {
  id: "REJECT_SPAM",
  label: "Mark as spam",
  targetState: "REJECTED_SPAM",
  tone: "danger",
  explanation: "Closes the report as spam. Only the organization owner can reopen it, with an authenticator code.",
};
const DUPLICATE: TriageAction = {
  id: "DUPLICATE",
  label: "Mark as duplicate",
  targetState: "DUPLICATE",
  tone: "neutral",
  explanation:
    "Links this report to the original. The researcher sees that it is a duplicate, never the original report's content or reporter.",
  needsCanonicalReport: true,
  note: { audience: "researcher", required: false, label: "Note for the researcher (optional)", field: "rejectionReasonCiphertext" },
};
const RISK_ACCEPT: TriageAction = {
  id: "RISK_ACCEPT",
  label: "Accept the risk",
  targetState: "RISK_ACCEPTED",
  tone: "danger",
  explanation: "Owner decision not to fix for now. Record why and when to review it again; the rationale stays internal.",
  note: { audience: "internal", required: true, label: "Risk rationale (internal)", field: "riskRationaleCiphertext" },
  needsReviewDate: true,
  needsStepUp: true,
};

function reopenAction(fromState: string): TriageAction {
  const spam = fromState === "REJECTED_SPAM";
  return {
    id: "REOPEN",
    label: "Reopen",
    targetState: "TRIAGING",
    tone: "neutral",
    explanation: spam
      ? "Recovers a report wrongly marked as spam. Owner only, with an authenticator code."
      : "Returns the report to triage, for example after a regression. The justification stays internal.",
    note: { audience: "internal", required: true, label: "Why it is being reopened (internal)", field: "auditJustificationCiphertext" },
    needsStepUp: spam,
  };
}

function elapsed(iso: string | null | undefined, now: Date): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && t <= now.getTime();
}

export function triageActionsFor(
  report: Pick<ReportItem, "state" | "infoTimeoutDue" | "retestTimeoutDue" | "capacityDeadlinePaused">,
  isOwner: boolean,
  now: Date = new Date(),
): TriageAction[] {
  const state = report.state ?? "";
  const paused = report.capacityDeadlinePaused === true;
  switch (state) {
    case "NEW":
      return [START_TRIAGE, REJECT_SPAM];
    case "TRIAGING":
      return [ACCEPT, NEED_MORE_INFO, DUPLICATE, REJECT_INVALID, REJECT_SPAM, ...(isOwner ? [RISK_ACCEPT] : [])];
    case "ACCEPTED":
      return isOwner ? [RISK_ACCEPT] : [];
    case "NEED_MORE_INFO":
      return !paused && elapsed(report.infoTimeoutDue, now)
        ? [
            {
              id: "CLOSE_INCOMPLETE",
              label: "Close as incomplete",
              targetState: "CLOSED_INCOMPLETE",
              tone: "neutral",
              explanation: "The researcher did not reply within 14 days.",
            },
          ]
        : [];
    case "RETEST_PENDING":
      return !paused && elapsed(report.retestTimeoutDue, now)
        ? [
            {
              id: "CLOSE_UNVERIFIED",
              label: "Close unverified",
              targetState: "CLOSED_UNVERIFIED_TIMEOUT",
              tone: "neutral",
              explanation: "Nobody confirmed the fix within the 14-day retest window. Record why it is being closed.",
              note: { audience: "internal", required: true, label: "Justification (internal)", field: "auditJustificationCiphertext" },
            },
          ]
        : [];
    default:
      if (!REOPENABLE.has(state)) return [];
      if (state === "REJECTED_SPAM" && !isOwner) return [];
      return [reopenAction(state)];
  }
}

/** Reports that may be the original of a duplicate: same organization, not this report, not a duplicate. */
export function canonicalCandidates(reports: ReportItem[], current: ReportItem): ReportItem[] {
  return reports.filter(
    (r) => r.uuid && r.uuid !== current.uuid && r.state !== "DUPLICATE" && r.state !== "WITHDRAWN",
  );
}

/** Mirrors the server's queue label for a lifecycle state (apps/api getReports). */
export function queueStatusForState(state: string): ReportItem["status"] {
  if (state === "ACCEPTED") return "Triaged";
  if (state === "RETEST_PENDING" || state === "FIX_PROPOSED") return "Retest pending";
  if (state === "VERIFIED_INTERNAL" || state === "VERIFIED_RESEARCHER") return "Resolved";
  return "Under review";
}

export const stateLabel = (state: string | undefined): string => stateWords(state);
