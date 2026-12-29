import { BadRequestException, ConflictException } from '@nestjs/common';
import { NotificationStatus, Prisma, ReportState } from '@prisma/client';
import { parseOpenPgpV6EncryptedMessage } from '../crypto/openpgp-envelope.helper.js';
import { REOPENABLE_TERMINAL_STATES } from './report-fsm.js';
import { notifyUsers, programTeam } from '../notifications/inbox.js';
import { enqueueTeamSlack } from '../notifications/team-slack.js';

/** Encrypted transition fields. Each must be a real OpenPGP v6 message, never plaintext (FR-7.3, FR-7.6). */
const CIPHERTEXT_FIELDS = ['rejectionReasonCiphertext', 'riskRationaleCiphertext', 'auditJustificationCiphertext'] as const;
type CiphertextField = (typeof CIPHERTEXT_FIELDS)[number];

export function assertTransitionCiphertexts(dto: Partial<Record<CiphertextField, string | undefined>>): void {
  for (const field of CIPHERTEXT_FIELDS) {
    const value = dto[field];
    if (value === undefined || value === null || value === '') continue;
    try {
      parseOpenPgpV6EncryptedMessage(value);
    } catch {
      throw new BadRequestException(`${field} must be an OpenPGP v6 PKESK + SEIPDv2 message.`);
    }
  }
}

/**
 * FR-5.5a: lock the report and its canonical parent in ascending primary-key order, so two defenders
 * marking two reports as duplicates of each other cannot deadlock, then require the parent to exist in
 * the same organization and not to be a duplicate itself.
 */
export async function lockDuplicatePair(
  tx: Prisma.TransactionClient,
  organizationId: string,
  reportId: string,
  canonicalId: string,
): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ id: string; state: string }>>`
    SELECT id::text AS id, state::text AS state FROM bbt_core.reports
    WHERE organization_id = ${organizationId}::uuid AND id IN (${reportId}::uuid, ${canonicalId}::uuid)
    ORDER BY id ASC
    FOR UPDATE`;
  const canonical = rows.find((r) => r.id === canonicalId);
  if (!canonical) {
    throw new BadRequestException('duplicateOfReportId must reference a report in the same organization.');
  }
  if (canonical.state === ReportState.DUPLICATE) {
    throw new ConflictException('The canonical report is itself a duplicate; link to its canonical report instead.');
  }
  return canonical.id;
}

/** Transitions whose Class C justification must be kept (FR-7.6 reopen, FR-7.4 timeout closure, FR-7.1 cancelled fix). */
export function requiresStoredJustification(fromState: ReportState, toState: ReportState): boolean {
  return (
    (REOPENABLE_TERMINAL_STATES.has(fromState) && toState === ReportState.TRIAGING) ||
    toState === ReportState.CLOSED_UNVERIFIED_TIMEOUT ||
    (fromState === ReportState.FIX_PROPOSED && toState === ReportState.ACCEPTED)
  );
}

export interface TransitionRecord {
  organizationId: string;
  reportId: string;
  displayId: string | null;
  operationalLabel: string | null;
  hunterId: string | null;
  /** Used for the in-app inbox: the assigned person, or the whole program team when nobody is assigned. */
  programId?: string;
  assignedDefenderId?: string | null;
  /** The researcher did this, so the team hears about it; otherwise the researcher does. */
  byResearcher?: boolean;
  /** Null for a guest researcher, who has no account. */
  actorUserId: string | null;
  action: string;
  fromState: ReportState;
  toState: ReportState;
  stateVersion: number;
  auditJustificationCiphertext?: string;
  now: Date;
}

/**
 * Writes the transition's durable side effects inside the same transaction as its audit row:
 * the Class C justification where one is mandatory, and a Class A outbox notification (FR-5.3) to the
 * submitting researcher. Guest reporters have no e-mail on file and follow status by tracking link.
 */
export async function recordTransitionSideEffects(tx: Prisma.TransactionClient, t: TransitionRecord): Promise<void> {
  if (requiresStoredJustification(t.fromState, t.toState)) {
    if (!t.auditJustificationCiphertext || !t.actorUserId) {
      throw new BadRequestException('A Class C auditJustificationCiphertext is required for this transition.');
    }
    await tx.reportTransitionJustification.create({
      data: {
        reportId: t.reportId,
        actorUserId: t.actorUserId,
        action: t.action,
        fromState: t.fromState,
        toState: t.toState,
        stateVersion: t.stateVersion,
        justificationCiphertext: t.auditJustificationCiphertext,
      },
    });
  }

  // BR-5.3: the team channel hears about every transition (Class A only), when a webhook is configured.
  await enqueueTeamSlack(tx, {
    organizationId: t.organizationId,
    reportId: t.reportId,
    eventType: 'REPORT_STATE_CHANGED',
    displayId: t.displayId,
    operationalLabel: t.operationalLabel,
    fromState: t.fromState,
    toState: t.toState,
  });

  // FR-5.6: the in-app inbox. A teammate assigned to the report also hears about changes others make.
  const event = { ...t, eventType: 'REPORT_STATE_CHANGED' };
  if (t.byResearcher) {
    const team = t.assignedDefenderId || !t.programId ? [t.assignedDefenderId] : await programTeam(tx, t.organizationId, t.programId);
    await notifyUsers(tx, event, team, t.actorUserId);
  } else {
    await notifyUsers(tx, event, [t.hunterId, t.assignedDefenderId], t.actorUserId);
  }

  if (!t.hunterId || t.hunterId === t.actorUserId) return;
  const hunter = await tx.user.findUnique({ where: { id: t.hunterId }, select: { email: true } });
  if (!hunter?.email) return;
  await tx.notificationOutbox.create({
    data: {
      organizationId: t.organizationId,
      reportId: t.reportId,
      eventType: 'REPORT_STATE_CHANGED',
      recipientEmail: hunter.email,
      // Class A metadata only: zero Class B/C bytes.
      payloadJson: JSON.stringify({
        eventType: 'REPORT_STATE_CHANGED',
        reportId: t.reportId,
        displayId: t.displayId,
        operationalLabel: t.operationalLabel,
        fromState: t.fromState,
        toState: t.toState,
        stateVersion: t.stateVersion,
        timestamp: t.now.toISOString(),
      }),
      status: NotificationStatus.PENDING,
    },
  });
}
