import { applyDecorators, UseGuards } from '@nestjs/common';
import { StepUpMfaGuard } from '../guards/step-up-mfa.guard.js';

/**
 * Requires a TOTP step-up verification within the last 10 minutes (FR-1.3c). Apply after the
 * class-level SessionAuthGuard/TenantScopeGuard: method guards run after class guards, so the
 * session is already resolved when StepUpMfaGuard reads session.mfaVerifiedAt.
 */
export const RequireStepUpMfa = () => applyDecorators(UseGuards(StepUpMfaGuard));
