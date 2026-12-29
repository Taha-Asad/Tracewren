/**
 * Class A lifecycle metadata the triage desk needs (FR-5.4 SLA countdowns, FR-7.5 clarification
 * timeout, FR-4.4 CVSS state). Dates are ISO strings; null means the clock is not running.
 * cvssScored distinguishes a real defender/server score from the list's display fallback.
 */
export interface ReportLifecycleSource {
  slaTriageDue?: Date | null;
  slaRemediationDue?: Date | null;
  infoTimeoutDue?: Date | null;
  capacityDeadlinePaused?: boolean | null;
  cvssVector?: string | null;
  cvssScore?: unknown;
  duplicateOfReportId?: string | null;
}

export function reportLifecycleFields(r: ReportLifecycleSource) {
  return {
    slaTriageDue: r.slaTriageDue?.toISOString() ?? null,
    slaRemediationDue: r.slaRemediationDue?.toISOString() ?? null,
    infoTimeoutDue: r.infoTimeoutDue?.toISOString() ?? null,
    capacityDeadlinePaused: r.capacityDeadlinePaused === true,
    cvssVector: r.cvssVector ?? null,
    cvssScored: r.cvssScore !== null && r.cvssScore !== undefined,
    duplicateOfReportId: r.duplicateOfReportId ?? null,
  };
}
