import type { TrackState } from "@/components/ui/Track";

/** Every OperationalLabel the API accepts, in plain words. */
export const PROBLEM_KINDS: Record<string, string> = {
  AUTHENTICATION_BYPASS: "Sign-in or access control",
  PRIVILEGE_ESCALATION: "Gaining more access than allowed",
  INJECTION_VULNERABILITY: "Injection",
  REMOTE_CODE_EXECUTION: "Running code on the system",
  DATA_EXFILTRATION: "Reading data that is not yours",
  DENIAL_OF_SERVICE: "Stopping the service",
  CONFIGURATION_INTEGRITY: "Configuration",
  UNSPECIFIED_SECURITY_DEFECT: "Something else",
};

export function problemKind(label?: string | null): string {
  if (!label) return "Security problem";
  const known = PROBLEM_KINDS[label.toUpperCase().replace(/[\s-]+/g, "_")];
  if (known) return known;
  const words = label.replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const STATE_WORDS: Record<string, string> = {
  NEW: "New",
  TRIAGING: "Being read",
  NEED_MORE_INFO: "Question for the researcher",
  ACCEPTED: "Needs a fix",
  FIX_PROPOSED: "Fix linked",
  RETEST_PENDING: "Waiting on retest",
  VERIFIED_RESEARCHER: "Verified by the researcher",
  VERIFIED_INTERNAL: "Verified by the team",
  CLOSED_UNVERIFIED_TIMEOUT: "Closed, never retested",
  CLOSED_INCOMPLETE: "Closed, no answer",
  RISK_ACCEPTED: "Risk accepted",
  REJECTED_INVALID: "Closed, not accepted",
  REJECTED_SPAM: "Marked as spam",
  DUPLICATE: "Already reported",
  WITHDRAWN: "Withdrawn",
};

export const stateWords = (state?: string | null) => STATE_WORDS[state ?? ""] ?? "Unknown";

const CLOSED = new Set(["VERIFIED_RESEARCHER", "VERIFIED_INTERNAL", "CLOSED_UNVERIFIED_TIMEOUT", "CLOSED_INCOMPLETE", "RISK_ACCEPTED", "REJECTED_INVALID", "REJECTED_SPAM", "DUPLICATE", "WITHDRAWN"]);
export const isClosed = (state?: string | null) => CLOSED.has(state ?? "");

/** Where a report stands on Reported, Triage, Fix, Retest, Closed. */
export function trackOf(state?: string | null, failedRetests = 0): TrackState {
  const loops = Math.max(0, failedRetests);
  switch (state) {
    case "TRIAGING":
    case "NEED_MORE_INFO":
      return { at: 1, loops };
    case "ACCEPTED":
      return { at: loops ? 2 : 1, loops };
    case "FIX_PROPOSED":
      return { at: 2, loops };
    case "RETEST_PENDING":
      return { at: 3, loops };
    case "VERIFIED_RESEARCHER":
    case "VERIFIED_INTERNAL":
      return { at: 4, loops, end: "verified" };
    case "CLOSED_UNVERIFIED_TIMEOUT":
      return { at: 4, loops, end: "timeout" };
    case "WITHDRAWN":
    case "REJECTED_SPAM":
    case "CLOSED_INCOMPLETE":
    case "REJECTED_INVALID":
    case "DUPLICATE":
    case "RISK_ACCEPTED":
      return { at: 1, loops, end: "stopped" };
    default:
      return { at: 0, loops };
  }
}

export function shortDate(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export function shortTime(iso?: string | null): string | null {
  const day = shortDate(iso);
  return day && iso ? `${day}, ${new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : null;
}
