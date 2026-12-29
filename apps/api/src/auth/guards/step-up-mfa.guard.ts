import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

/** 10-minute step-up MFA freshness window per SRS FR-1.3c. */
export const STEP_UP_MFA_WINDOW_MS = 10 * 60 * 1000;

export function isStepUpMfaFresh(mfaVerifiedAt: Date | string | null | undefined, nowMs = Date.now()): boolean {
  if (!mfaVerifiedAt) return false;
  const ts = mfaVerifiedAt instanceof Date ? mfaVerifiedAt.getTime() : new Date(mfaVerifiedAt).getTime();
  if (Number.isNaN(ts)) return false;
  return nowMs - ts >= 0 && nowMs - ts <= STEP_UP_MFA_WINDOW_MS;
}

@Injectable()
export class StepUpMfaGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const mfaVerifiedAt = req.session?.mfaVerifiedAt;

    if (!isStepUpMfaFresh(mfaVerifiedAt)) {
      throw new ForbiddenException({
        code: 'MFA_STEP_UP_REQUIRED',
        message: 'Recent TOTP step-up verification (within 10 minutes) is required for this privileged action.',
      });
    }

    return true;
  }
}
