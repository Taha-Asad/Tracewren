import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ActorType, Prisma, RemediationStatus, ReportState, type Report } from '@prisma/client';
import type { AuditService } from '../audit/audit.service.js';
import { parseOpenPgpV6EncryptedMessage } from '../crypto/openpgp-envelope.helper.js';
import { runResearcherResponseOrPause, type ResearcherResponseOutcome } from '../database/capacity-pause.js';
import { markQuotaPriority0 } from '../database/quota-errors.js';
import { notifyUsers, programTeam } from '../notifications/inbox.js';
import type { GuestBodyAction } from './dto/guest-mutation.dto.js';
import { validateReportTransition } from './report-fsm.js';
import { recordTransitionSideEffects } from './transition-side-effects.js';

/**
 * What the submitting researcher may see of their own report (FR-1.2b): Class A and Class B only. Used by the
 * guest link and by the signed-in researcher, so the two can never drift apart.
 */
export const RESEARCHER_REPORT_SELECT = {
  id: true,
  organizationId: true,
  programId: true,
  program: { select: { slug: true, name: true } },
  hunterId: true,
  infoTimeoutDue: true,
  retestTimeoutDue: true,
  slaTriageDue: true,
  slaRemediationDue: true,
  duplicateOfReportId: true,
  rejectionCode: true,
  acknowledgment: { select: { displayName: true, status: true } },
  displayId: true,
  guestActorId: true,
  guestPublicKey: true,
  state: true,
  stateVersion: true,
  reportRecipientVersion: true,
  operationalLabel: true,
  assetScope: true,
  cvssVector: true,
  cvssScore: true,
  cvssSuggested: true,
  titleCiphertext: true,
  encryptedPayload: true,
  payloadBodySha256: true,
  rejectionReasonCiphertext: true,
  remediationAttemptNo: true,
  createdAt: true,
  updatedAt: true,
  messages: {
    where: { lane: 'RESEARCHER_ORG' },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      lane: true,
      senderActorType: true,
      encryptedBody: true,
      createdAt: true,
    } satisfies Prisma.DiscussionMessageSelect,
  },
  cvssHistory: {
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      newVector: true,
      newScore: true,
      explanationCiphertext: true,
      createdAt: true,
    } satisfies Prisma.CvssAssessmentHistorySelect,
  },
  remediations: {
    orderBy: { attemptNo: 'desc' },
    select: {
      id: true,
      attemptNo: true,
      status: true,
      evidenceType: true,
      commitSha: true,
      targetBranch: true,
      deploymentEnv: true,
      deployedVersion: true,
      deployedAt: true,
      createdAt: true,
    } satisfies Prisma.RemediationRecordSelect,
  },
} satisfies Prisma.ReportSelect;

export type ResearcherActor =
  | { type: typeof ActorType.GUEST; guestActorId: string }
  | { type: typeof ActorType.HUNTER; userId: string };

export interface ResearcherActionInput {
  action: GuestBodyAction;
  stateVersion: number;
  remediationRecordId?: string;
  encryptedBody?: string;
  creditName?: string;
  /** Guests sign this hash; for a signed-in researcher the server computes it. */
  payloadSha256?: string;
}

const NEEDS_BODY = new Set<GuestBodyAction>(['POST_COMMENT', 'VERIFIED_RESEARCHER', 'RETEST_FAILED']);
const CREDITABLE = new Set<ReportState>([ReportState.VERIFIED_RESEARCHER, ReportState.VERIFIED_INTERNAL]);

/** Checks an action's own payload and returns its hash for the audit record. Pure CPU, no database. */
export function assertResearcherPayload(input: ResearcherActionInput): string {
  let actual: string | null = null;
  if (NEEDS_BODY.has(input.action)) {
    if (!input.encryptedBody?.trim()) {
      throw new BadRequestException(`Action ${input.action} requires an OpenPGP v6 encryptedBody.`);
    }
    actual = parseOpenPgpV6EncryptedMessage(input.encryptedBody).seipdv2BodySha256;
    if (input.payloadSha256 !== undefined && actual !== input.payloadSha256.toLowerCase()) {
      throw new BadRequestException('payloadSha256 does not match the OpenPGP v6 SEIPDv2 ciphertext body.');
    }
  }
  if ((input.action === 'VERIFIED_RESEARCHER' || input.action === 'RETEST_FAILED') && !input.remediationRecordId) {
    throw new BadRequestException(`Action ${input.action} requires remediationRecordId (FR-1.6f).`);
  }
  if (input.action === 'REQUEST_CREDIT') {
    const name = cleanCreditName(input.creditName);
    actual = createHash('sha256').update(name, 'utf8').digest('hex');
    if (input.payloadSha256 !== undefined && actual !== input.payloadSha256.toLowerCase()) {
      throw new BadRequestException('payloadSha256 does not match creditName.');
    }
  }
  return actual ?? input.payloadSha256?.toLowerCase() ?? createHash('sha256').update(input.action).digest('hex');
}

/** A public name is one line of ordinary text. */
export function cleanCreditName(value: string | undefined): string {
  const name = (value ?? '').trim();
  // \p{C} is every control, invisible and direction-changing character.
  if (name.length < 2 || name.length > 60 || /[\p{C}<>]/u.test(name)) {
    throw new BadRequestException('Give a name of 2 to 60 characters, on one line.');
  }
  return name;
}

/**
 * Runs one researcher action on a report the caller has locked (organizations, then reports) and already matched
 * to this researcher. The change, its audit row, notifications and `afterApply` commit or roll back together.
 */
export async function runResearcherAction(
  tx: Prisma.TransactionClient,
  audit: AuditService,
  params: {
    organizationId: string;
    organizationSlug: string;
    report: Report;
    actor: ResearcherActor;
    input: ResearcherActionInput;
    afterApply?: (response: Record<string, unknown>) => Promise<void>;
  },
): Promise<ResearcherResponseOutcome<Record<string, unknown>>> {
  const { report, input, organizationId } = params;
  if (report.stateVersion !== input.stateVersion) {
    throw new ConflictException(`Stale stateVersion: expected ${report.stateVersion}, got ${input.stateVersion}.`);
  }
  // SRS Section 2.6 Priority-0 allowlist: clarification replies, withdrawals and retest attestations.
  if (input.action === 'WITHDRAW_REPORT' || input.remediationRecordId || report.state === ReportState.NEED_MORE_INFO) {
    await markQuotaPriority0(tx);
  }
  // FR-8.4: a quota rejection while the report waits on the researcher pauses its deadline instead.
  return runResearcherResponseOrPause(tx, { organizationId, reportId: report.id, reportState: report.state }, async () => {
    const response = await apply(tx, audit, params);
    await params.afterApply?.(response);
    return response;
  });
}

async function apply(
  tx: Prisma.TransactionClient,
  audit: AuditService,
  params: { organizationId: string; organizationSlug: string; report: Report; actor: ResearcherActor; input: ResearcherActionInput },
): Promise<Record<string, unknown>> {
  const { organizationId, organizationSlug, report, actor, input } = params;
  const payloadSha256 = assertResearcherPayload(input);
  const reportId = report.id;
  const userId = actor.type === ActorType.HUNTER ? actor.userId : null;
  const guestActorId = actor.type === ActorType.GUEST ? actor.guestActorId : null;
  const prefix = actor.type === ActorType.HUNTER ? 'RESEARCHER' : 'GUEST';
  const now = new Date();

  let response: Record<string, unknown> = { success: true, action: input.action, stateVersion: report.stateVersion };
  let auditAction: string;
  let toState: ReportState = report.state;
  let fix: { id: string; attemptNo: number; deploymentEnv: string | null; deployedVersion: string | null; evidence: RemediationEvidence } | null = null;

  const moveTo = async (next: ReportState, data: Prisma.ReportUncheckedUpdateManyInput = {}) => {
    const updated = await tx.report.updateMany({
      where: { id: reportId, organizationId, state: report.state, stateVersion: input.stateVersion },
      data: { ...data, state: next, stateVersion: { increment: 1 } },
    });
    if (updated.count !== 1) throw new ConflictException('Concurrent state update detected.');
    toState = next;
    response = { ...response, state: next, stateVersion: input.stateVersion + 1 };
  };

  if (input.action === 'POST_COMMENT') {
    if (report.state === ReportState.WITHDRAWN) throw new ConflictException('This report was withdrawn, so its conversation is closed.');
    const message = await tx.discussionMessage.create({
      data: {
        reportId,
        lane: 'RESEARCHER_ORG',
        senderActorType: actor.type,
        senderUserId: userId,
        senderGuestActorId: guestActorId,
        encryptedBody: input.encryptedBody!,
        bodySha256: payloadSha256,
      },
      select: { id: true, lane: true, senderActorType: true, createdAt: true } satisfies Prisma.DiscussionMessageSelect,
    });
    auditAction = `${prefix}_COMMENT_POSTED`;
    response = { ...response, message };
    // FR-7.5: the researcher's answer is what ends the question and stops the 14-day clock.
    if (report.state === ReportState.NEED_MORE_INFO) {
      await moveTo(ReportState.TRIAGING, { infoTimeoutDue: null, capacityDeadlinePaused: false, capacityPausedAt: null });
      auditAction = `${prefix}_CLARIFICATION_POSTED`;
    }
  } else if (input.action === 'WITHDRAW_REPORT') {
    const self = userId ?? guestActorId!;
    validateReportTransition({ reportId, fromState: report.state, toState: ReportState.WITHDRAWN, actorUserId: self, reportHunterId: self });
    await moveTo(ReportState.WITHDRAWN);
    auditAction = 'REPORT_WITHDRAWN';
  } else if (input.action === 'REQUEST_CREDIT') {
    if (!CREDITABLE.has(report.state)) throw new ConflictException('A public thank you can be asked for once the fix is verified.');
    const existing = await tx.programAcknowledgment.findUnique({ where: { reportId }, select: { status: true } });
    if (existing?.status === 'PUBLISHED') throw new ConflictException('This report is already thanked in public.');
    const displayName = cleanCreditName(input.creditName);
    await tx.programAcknowledgment.upsert({
      where: { reportId },
      create: { organizationId, programId: report.programId, reportId, displayName },
      update: { displayName, status: 'REQUESTED', requestedAt: now, decidedAt: null, decidedByUserId: null },
    });
    auditAction = 'ACKNOWLEDGMENT_REQUESTED';
    response = { ...response, acknowledgment: { displayName, status: 'REQUESTED' } };
  } else {
    const confirmed = input.action === 'VERIFIED_RESEARCHER';
    const target = confirmed ? ReportState.VERIFIED_RESEARCHER : ReportState.ACCEPTED;
    // FR-1.6f.2: must be the report's ACTIVE, deployed attempt, not any earlier one.
    const record = await tx.remediationRecord.findFirst({ where: { id: input.remediationRecordId!, reportId } });
    if (!record) {
      throw new BadRequestException(`Remediation record '${input.remediationRecordId}' not found on report '${reportId}'.`);
    }
    if (record.attemptNo !== report.remediationAttemptNo) {
      throw new ConflictException(
        `Remediation record '${input.remediationRecordId}' is attempt ${record.attemptNo}; the active attempt is ${report.remediationAttemptNo}.`,
      );
    }
    const self = userId ?? guestActorId!;
    validateReportTransition({
      reportId,
      fromState: report.state,
      toState: target,
      actorUserId: self,
      reportHunterId: self,
      verificationNotesCiphertext: input.encryptedBody,
    });
    if (record.status !== RemediationStatus.DEPLOYED) {
      throw new ConflictException('This fix is not recorded as deployed, so there is nothing to retest yet.');
    }
    const retestEvidence = await tx.retestEvidence.create({
      data: {
        reportId,
        remediationRecordId: record.id,
        attemptNo: record.attemptNo,
        verifierActorType: actor.type,
        verifierUserId: userId,
        verifierGuestActorId: guestActorId,
        fixConfirmed: confirmed,
        verificationNotesCiphertext: input.encryptedBody!,
      },
      select: { id: true, attemptNo: true, fixConfirmed: true, retestDate: true } satisfies Prisma.RetestEvidenceSelect,
    });
    const closed = await tx.remediationRecord.updateMany({
      where: { id: record.id, status: RemediationStatus.DEPLOYED },
      data: { status: confirmed ? RemediationStatus.VERIFIED : RemediationStatus.FAILED },
    });
    if (closed.count !== 1) throw new ConflictException('The fix changed while you were testing. Reload and try again.');
    await moveTo(target, { retestTimeoutDue: null, capacityDeadlinePaused: false, capacityPausedAt: null });
    auditAction = confirmed ? 'RETEST_VERIFIED_RESEARCHER' : 'RETEST_FAILED';
    fix = { id: record.id, attemptNo: record.attemptNo, deploymentEnv: record.deploymentEnv, deployedVersion: record.deployedVersion, evidence: remediationEvidence(record) };
    response = { ...response, retestEvidence };
  }

  await audit.appendEvent(
    {
      organizationId,
      organizationSlug,
      reportId,
      actorType: actor.type,
      actorUserId: userId,
      actorGuestActorId: guestActorId,
      action: auditAction,
      targetEntityType: 'REPORT',
      targetEntityId: reportId,
      stateVersion: response.stateVersion as number,
      fromState: report.state,
      toState,
      remediationRecordId: fix?.id ?? null,
      remediationAttemptNo: fix?.attemptNo ?? null,
      deploymentEnv: fix?.deploymentEnv ?? null,
      deployedVersion: fix?.deployedVersion ?? null,
      evidence: fix?.evidence ?? null,
      evidencePayloadSha256: payloadSha256,
      timestamp: now,
    },
    tx,
  );

  const event = { organizationId, reportId, displayId: report.displayId, operationalLabel: report.operationalLabel, fromState: report.state, toState };
  if (toState !== report.state) {
    await recordTransitionSideEffects(tx, {
      ...event,
      programId: report.programId,
      assignedDefenderId: report.assignedDefenderId,
      byResearcher: true,
      hunterId: report.hunterId,
      actorUserId: userId,
      action: auditAction,
      stateVersion: response.stateVersion as number,
      now,
    });
  } else {
    const team = report.assignedDefenderId && input.action === 'POST_COMMENT' ? [report.assignedDefenderId] : await programTeam(tx, organizationId, report.programId);
    await notifyUsers(tx, { ...event, eventType: input.action === 'POST_COMMENT' ? 'RESEARCHER_MESSAGE' : 'CREDIT_REQUESTED' }, team);
  }
  return response;
}

export interface RemediationEvidence {
  evidence_type: string | null;
  commit_sha: string | null;
  branch_name: string | null;
  config_hash: string | null;
}

/** The evidence values committed to by an audit row (FR-8.5c), so a certificate can later reveal or hide them. */
export function remediationEvidence(r: { evidenceType: string; commitSha: string | null; targetBranch: string | null; configHash: string | null }): RemediationEvidence {
  return { evidence_type: r.evidenceType, commit_sha: r.commitSha, branch_name: r.targetBranch, config_hash: r.configHash };
}
