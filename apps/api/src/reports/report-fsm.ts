import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { MembershipRole, RejectionCode, ReportState } from '@prisma/client';
import { isStepUpMfaFresh } from '../auth/guards/step-up-mfa.guard.js';

/**
 * Deterministic 15-State Vulnerability Lifecycle FSM (SRS FR-7.1a, FR-7.2–FR-7.6).
 * Only WITHDRAWN is permanently non-reopenable.
 */
export const ALLOWED_REPORT_TRANSITIONS: Record<ReportState, readonly ReportState[]> = {
  [ReportState.NEW]: [ReportState.TRIAGING, ReportState.REJECTED_SPAM, ReportState.WITHDRAWN],
  [ReportState.TRIAGING]: [
    ReportState.NEED_MORE_INFO,
    ReportState.ACCEPTED,
    ReportState.RISK_ACCEPTED,
    ReportState.REJECTED_INVALID,
    ReportState.DUPLICATE,
    ReportState.REJECTED_SPAM,
    ReportState.WITHDRAWN,
  ],
  [ReportState.NEED_MORE_INFO]: [ReportState.TRIAGING, ReportState.CLOSED_INCOMPLETE],
  [ReportState.ACCEPTED]: [ReportState.FIX_PROPOSED, ReportState.RISK_ACCEPTED],
  [ReportState.FIX_PROPOSED]: [ReportState.RETEST_PENDING, ReportState.ACCEPTED],
  [ReportState.RETEST_PENDING]: [
    ReportState.VERIFIED_RESEARCHER,
    ReportState.VERIFIED_INTERNAL,
    ReportState.CLOSED_UNVERIFIED_TIMEOUT,
    ReportState.ACCEPTED,
  ],
  [ReportState.VERIFIED_RESEARCHER]: [ReportState.TRIAGING],
  [ReportState.VERIFIED_INTERNAL]: [ReportState.TRIAGING],
  [ReportState.CLOSED_UNVERIFIED_TIMEOUT]: [ReportState.TRIAGING],
  [ReportState.CLOSED_INCOMPLETE]: [ReportState.TRIAGING],
  [ReportState.RISK_ACCEPTED]: [ReportState.TRIAGING],
  [ReportState.REJECTED_INVALID]: [ReportState.TRIAGING],
  [ReportState.DUPLICATE]: [ReportState.TRIAGING],
  [ReportState.REJECTED_SPAM]: [ReportState.TRIAGING],
  [ReportState.WITHDRAWN]: [], // Permanently terminal (FR-7.3 / FR-7.6)
};

export const REOPENABLE_TERMINAL_STATES = new Set<ReportState>([
  ReportState.VERIFIED_RESEARCHER,
  ReportState.VERIFIED_INTERNAL,
  ReportState.CLOSED_UNVERIFIED_TIMEOUT,
  ReportState.CLOSED_INCOMPLETE,
  ReportState.RISK_ACCEPTED,
  ReportState.REJECTED_INVALID,
  ReportState.DUPLICATE,
  ReportState.REJECTED_SPAM,
]);

/** Nothing more happens in these states unless somebody reopens the report. */
export const CLOSED_REPORT_STATES = new Set<ReportState>([...REOPENABLE_TERMINAL_STATES, ReportState.WITHDRAWN]);

export interface TransitionValidationContext {
  reportId: string;
  fromState: ReportState;
  toState: ReportState;
  actorUserId: string;
  actorRole?: MembershipRole | string;
  reportHunterId?: string | null;
  mfaVerifiedAt?: Date | string | null;
  retestTimeoutDue?: Date | null;
  infoTimeoutDue?: Date | null;
  capacityDeadlinePaused?: boolean;
  rejectionCode?: RejectionCode;
  rejectionReasonCiphertext?: string;
  duplicateOfReportId?: string;
  riskRationaleCiphertext?: string;
  riskReviewDate?: string;
  auditJustificationCiphertext?: string;
  verificationNotesCiphertext?: string;
  verifierAuthoredFix?: boolean;
  now?: Date;
}

export function isTransitionAllowed(from: ReportState, to: ReportState): boolean {
  return ALLOWED_REPORT_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Validates state transition graph, RBAC/step-up MFA authority, and mandatory fields per SRS FR-7.1–FR-7.6.
 */
export function validateReportTransition(ctx: TransitionValidationContext): { action: string } {
  const now = ctx.now ?? new Date();

  if (ctx.fromState === ReportState.WITHDRAWN) {
    throw new BadRequestException('WITHDRAWN reports are permanently terminal and cannot be reopened.');
  }
  if (!isTransitionAllowed(ctx.fromState, ctx.toState)) {
    throw new BadRequestException(
      `Invalid report state transition: ${ctx.fromState} -> ${ctx.toState} is forbidden by the 15-state FSM.`,
    );
  }

  // Reopen from any terminal state -> TRIAGING (FR-7.6)
  if (REOPENABLE_TERMINAL_STATES.has(ctx.fromState) && ctx.toState === ReportState.TRIAGING) {
    if (!ctx.auditJustificationCiphertext?.trim()) {
      throw new BadRequestException('Class C auditJustificationCiphertext is required to reopen a closed report.');
    }
    if (ctx.fromState === ReportState.REJECTED_SPAM) {
      if (ctx.actorRole !== MembershipRole.ORG_OWNER) {
        throw new ForbiddenException('Only ORG_OWNER can reopen a REJECTED_SPAM report.');
      }
      if (!isStepUpMfaFresh(ctx.mfaVerifiedAt, now.getTime())) {
        throw new ForbiddenException({
          code: 'MFA_STEP_UP_REQUIRED',
          message: 'Step-up TOTP MFA within 10 minutes is required to reopen a REJECTED_SPAM report.',
        });
      }
      return { action: 'REOPEN_SPAM_RECOVERY' };
    }
    return { action: 'REOPEN_REGRESSION' };
  }

  // WITHDRAWN: submitting researcher only (FR-7.3)
  if (ctx.toState === ReportState.WITHDRAWN) {
    if (!ctx.reportHunterId || ctx.reportHunterId !== ctx.actorUserId) {
      throw new ForbiddenException('Only the submitting researcher may withdraw a report.');
    }
    return { action: 'REPORT_WITHDRAWN' };
  }

  // RISK_ACCEPTED: ORG_OWNER + step-up MFA + rationale + review date (FR-7.3)
  if (ctx.toState === ReportState.RISK_ACCEPTED) {
    if (ctx.actorRole !== MembershipRole.ORG_OWNER) {
      throw new ForbiddenException('Only ORG_OWNER may transition a report to RISK_ACCEPTED.');
    }
    if (!isStepUpMfaFresh(ctx.mfaVerifiedAt, now.getTime())) {
      throw new ForbiddenException({
        code: 'MFA_STEP_UP_REQUIRED',
        message: 'Step-up TOTP MFA within 10 minutes is required for RISK_ACCEPTED.',
      });
    }
    if (!ctx.riskRationaleCiphertext?.trim()) {
      throw new BadRequestException('Class C riskRationaleCiphertext is required for RISK_ACCEPTED.');
    }
    if (!ctx.riskReviewDate || Number.isNaN(new Date(ctx.riskReviewDate).getTime())) {
      throw new BadRequestException('A valid ISO-8601 riskReviewDate is required for RISK_ACCEPTED.');
    }
    return { action: 'RISK_ACCEPTED' };
  }

  if (ctx.toState === ReportState.REJECTED_INVALID) {
    if (!ctx.rejectionCode || !ctx.rejectionReasonCiphertext?.trim()) {
      throw new BadRequestException('rejectionCode and Class B rejectionReasonCiphertext are required.');
    }
    return { action: 'REJECTED_INVALID' };
  }

  if (ctx.toState === ReportState.DUPLICATE) {
    if (!ctx.duplicateOfReportId || ctx.duplicateOfReportId === ctx.reportId) {
      throw new BadRequestException('A distinct duplicateOfReportId is required for DUPLICATE.');
    }
    return { action: 'MARKED_DUPLICATE' };
  }

  if (ctx.toState === ReportState.CLOSED_UNVERIFIED_TIMEOUT) {
    if (!ctx.auditJustificationCiphertext?.trim()) {
      throw new BadRequestException('Class C auditJustificationCiphertext is required for CLOSED_UNVERIFIED_TIMEOUT.');
    }
    if (ctx.capacityDeadlinePaused) {
      throw new BadRequestException('Cannot close for timeout while capacity_deadline_paused is active.');
    }
    if (!ctx.retestTimeoutDue || ctx.retestTimeoutDue.getTime() > now.getTime()) {
      throw new BadRequestException('Retest 14-day inactivity timeout has not yet elapsed.');
    }
    return { action: 'CLOSED_UNVERIFIED_TIMEOUT' };
  }

  if (ctx.toState === ReportState.CLOSED_INCOMPLETE) {
    if (ctx.capacityDeadlinePaused) {
      throw new BadRequestException('Cannot close incomplete while capacity_deadline_paused is active.');
    }
    if (!ctx.infoTimeoutDue || ctx.infoTimeoutDue.getTime() > now.getTime()) {
      throw new BadRequestException('Clarification 14-day inactivity timeout has not yet elapsed.');
    }
    return { action: 'CLOSED_INCOMPLETE' };
  }

  if (ctx.toState === ReportState.VERIFIED_INTERNAL) {
    if (!ctx.verificationNotesCiphertext?.trim() || typeof ctx.verifierAuthoredFix !== 'boolean') {
      throw new BadRequestException(
        'Class B verificationNotesCiphertext and boolean verifierAuthoredFix disclosure are required for VERIFIED_INTERNAL.',
      );
    }
    return { action: 'VERIFIED_INTERNAL' };
  }

  if (ctx.toState === ReportState.VERIFIED_RESEARCHER) {
    if (!ctx.verificationNotesCiphertext?.trim()) {
      throw new BadRequestException('Class B verificationNotesCiphertext is required for VERIFIED_RESEARCHER.');
    }
    return { action: 'VERIFIED_RESEARCHER' };
  }

  if (ctx.fromState === ReportState.FIX_PROPOSED && ctx.toState === ReportState.ACCEPTED) {
    // Like a reopen, a cancelled fix needs a reason the team can read later, whoever calls the API.
    if (!ctx.auditJustificationCiphertext?.trim()) {
      throw new BadRequestException('Class C auditJustificationCiphertext is required to cancel a proposed fix.');
    }
    return { action: 'CANCEL_PROPOSED_FIX' };
  }
  if (ctx.fromState === ReportState.RETEST_PENDING && ctx.toState === ReportState.ACCEPTED) {
    return { action: 'RETEST_FAILED' };
  }

  return { action: `STATE_${ctx.fromState}_TO_${ctx.toState}` };
}
