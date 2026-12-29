import { ActorType, NotificationStatus, Prisma, ReportState } from '@prisma/client';
import type { AuditService } from '../audit/audit.service.js';
import { notifyUsers } from '../notifications/inbox.js';
import { enqueueTeamSlack } from '../notifications/team-slack.js';

/**
 * Per-tenant deadline handling for the hourly scheduler (FR-5.4, FR-7.5; DEC-028).
 * Phase 1 only lists candidates; this runs one transaction per organization that locks
 * organizations -> reports (ORDER BY id) and re-checks every condition under the lock, so a
 * researcher reply, a pause or a second scheduler run that got there first wins and nothing is
 * applied twice. Each change commits atomically with its signed audit row and outbox entry.
 */

export type DeadlineOutcome =
  | 'INFO_TIMEOUT_CLOSED'
  | 'RETEST_TIMEOUT_CLOSED'
  | 'SLA_TRIAGE_BREACHED'
  | 'SLA_REMEDIATION_BREACHED';

export interface DeadlineCandidateReport {
  id: string;
  displayId: string | null;
  state: ReportState;
  stateVersion: number;
  capacityDeadlinePaused: boolean;
  infoTimeoutDue: Date | null;
  retestTimeoutDue: Date | null;
  slaTriageDue: Date | null;
  slaRemediationDue: Date | null;
  slaTriageAlertedAt: Date | null;
  slaRemediationAlertedAt: Date | null;
}

const due = (at: Date | null, now: Date) => at !== null && at.getTime() <= now.getTime();

/** Pure decision: what (if anything) is overdue for this report right now. */
export function decideDeadlineOutcome(report: DeadlineCandidateReport, now: Date): DeadlineOutcome | null {
  if (report.capacityDeadlinePaused) return null;
  if (report.state === ReportState.NEED_MORE_INFO && due(report.infoTimeoutDue, now)) return 'INFO_TIMEOUT_CLOSED';
  if (report.state === ReportState.RETEST_PENDING && due(report.retestTimeoutDue, now)) return 'RETEST_TIMEOUT_CLOSED';
  if (
    (report.state === ReportState.NEW || report.state === ReportState.TRIAGING) &&
    due(report.slaTriageDue, now) &&
    report.slaTriageAlertedAt === null
  ) {
    return 'SLA_TRIAGE_BREACHED';
  }
  if (
    (report.state === ReportState.ACCEPTED || report.state === ReportState.FIX_PROPOSED) &&
    due(report.slaRemediationDue, now) &&
    report.slaRemediationAlertedAt === null
  ) {
    return 'SLA_REMEDIATION_BREACHED';
  }
  return null;
}

const CLOSE_TARGET: Partial<Record<DeadlineOutcome, ReportState>> = {
  INFO_TIMEOUT_CLOSED: ReportState.CLOSED_INCOMPLETE,
  RETEST_TIMEOUT_CLOSED: ReportState.CLOSED_UNVERIFIED_TIMEOUT,
};

const AUDIT_ACTION: Record<DeadlineOutcome, string> = {
  INFO_TIMEOUT_CLOSED: 'REPORT_INFO_TIMEOUT_CLOSED',
  RETEST_TIMEOUT_CLOSED: 'REPORT_RETEST_TIMEOUT_CLOSED',
  SLA_TRIAGE_BREACHED: 'REPORT_SLA_TRIAGE_BREACHED',
  SLA_REMEDIATION_BREACHED: 'REPORT_SLA_REMEDIATION_BREACHED',
};

export interface DeadlineTenantResult {
  organizationId: string;
  applied: Array<{ reportId: string; outcome: DeadlineOutcome }>;
  skipped: number;
}

/**
 * Applies overdue outcomes for one organization inside the caller's tenant transaction.
 * The transaction must already carry app.current_tenant_id = organizationId.
 */
export async function applyTenantDeadlines(params: {
  tx: Prisma.TransactionClient;
  audit: Pick<AuditService, 'appendEvent'>;
  organizationId: string;
  reportIds: string[];
  now: Date;
}): Promise<DeadlineTenantResult> {
  const { tx, audit, organizationId, now } = params;
  const result: DeadlineTenantResult = { organizationId, applied: [], skipped: 0 };
  const reportIds = [...new Set(params.reportIds)].sort();
  if (reportIds.length === 0) return result;

  // Canonical lock order: organizations -> reports (ORDER BY id) -> audit heads (inside appendEvent).
  const orgRows = await tx.$queryRaw<Array<{ slug: string }>>`
    SELECT slug FROM bbt_core.organizations WHERE id = ${organizationId}::uuid FOR UPDATE`;
  if (orgRows.length === 0) {
    result.skipped = reportIds.length;
    return result;
  }
  const organizationSlug = orgRows[0].slug;
  await tx.$queryRaw`
    SELECT id FROM bbt_core.reports
     WHERE organization_id = ${organizationId}::uuid AND id = ANY(${reportIds}::uuid[])
     ORDER BY id ASC
     FOR UPDATE`;

  const reports = await tx.report.findMany({
    where: { organizationId, id: { in: reportIds } },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      displayId: true,
      state: true,
      stateVersion: true,
      capacityDeadlinePaused: true,
      infoTimeoutDue: true,
      retestTimeoutDue: true,
      slaTriageDue: true,
      slaRemediationDue: true,
      slaTriageAlertedAt: true,
      slaRemediationAlertedAt: true,
      operationalLabel: true,
      hunterId: true,
      assignedDefenderId: true,
      hunter: { select: { email: true } },
      assignedDefender: { select: { email: true } },
    },
  });
  result.skipped = reportIds.length - reports.length;

  for (const report of reports) {
    const outcome = decideDeadlineOutcome(report, now);
    if (!outcome) {
      result.skipped += 1;
      continue;
    }

    const closeTo = CLOSE_TARGET[outcome];
    const nextVersion = closeTo ? report.stateVersion + 1 : report.stateVersion;
    const data: Prisma.ReportUncheckedUpdateInput = closeTo
      ? {
          state: closeTo,
          stateVersion: nextVersion,
          ...(outcome === 'INFO_TIMEOUT_CLOSED' ? { infoTimeoutDue: null } : { retestTimeoutDue: null }),
        }
      : outcome === 'SLA_TRIAGE_BREACHED'
        ? { slaTriageAlertedAt: now }
        : { slaRemediationAlertedAt: now };
    await tx.report.update({ where: { id: report.id }, data });

    await audit.appendEvent(
      {
        organizationId,
        organizationSlug,
        reportId: report.id,
        actorType: closeTo ? ActorType.TIMEOUT : ActorType.SYSTEM,
        actorUserId: null,
        actorRoleCategory: 'SCHEDULER',
        action: AUDIT_ACTION[outcome],
        targetEntityType: 'REPORT',
        targetEntityId: report.id,
        stateVersion: nextVersion,
        fromState: report.state,
        toState: closeTo ?? report.state,
        timestamp: now,
      },
      tx,
    );

    await enqueueTeamSlack(tx, {
      organizationId,
      reportId: report.id,
      eventType: outcome,
      displayId: report.displayId,
      fromState: report.state,
      toState: closeTo ?? report.state,
    });

    await notifyUsers(
      tx,
      {
        organizationId,
        reportId: report.id,
        eventType: outcome,
        displayId: report.displayId,
        operationalLabel: report.operationalLabel,
        fromState: report.state,
        toState: closeTo ?? report.state,
      },
      closeTo ? [report.hunterId, report.assignedDefenderId] : [report.assignedDefenderId],
    );

    // Closures notify the submitting researcher; SLA breaches notify the assigned defender.
    // Guest reporters have no e-mail on file and follow status through their tracking link.
    const recipientEmail = closeTo ? report.hunter?.email : report.assignedDefender?.email;
    if (recipientEmail) {
      await tx.notificationOutbox.create({
        data: {
          organizationId,
          reportId: report.id,
          eventType: outcome,
          recipientEmail,
          payloadJson: JSON.stringify({
            eventType: outcome,
            reportId: report.id,
            displayId: report.displayId,
            fromState: report.state,
            toState: closeTo ?? report.state,
            stateVersion: nextVersion,
          }),
          status: NotificationStatus.PENDING,
        },
      });
    }
    result.applied.push({ reportId: report.id, outcome });
  }
  return result;
}
