import { describe, expect, it, vi } from 'vitest';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ForbiddenException } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { EmailController } from './email/email.controller.js';
import { KeysController } from './keys/keys.controller.js';
import { SecurityTxtController } from './security-txt/security-txt.controller.js';
import { StepUpMfaGuard } from './auth/guards/step-up-mfa.guard.js';
import { AppService } from './app.service.js';

/** FR-1.3c: every privileged owner action listed in the SRS must carry the 10-minute TOTP step-up guard. */
function methodGuards(controller: { prototype: object }, method: string): unknown[] {
  const handler = (controller.prototype as Record<string, unknown>)[method] as object;
  return (Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[] | undefined) ?? [];
}

describe('FR-1.3c step-up coverage', () => {
  it.each([
    [AppController, 'createProgram', '(1) activating a program'],
    [KeysController, 'rotateRecoveryKey', '(1) rotating the recovery key'],
    [EmailController, 'sendInvitation', '(3) adding a member'],
    [KeysController, 'offboardDefender', '(3) offboarding a program defender'],
    [AppController, 'saveOrgGithub', '(5) configuring the GitHub PAT'],
  ])('%o.%s requires step-up: %s', (controller, method, _label) => {
    expect(methodGuards(controller, method)).toContain(StepUpMfaGuard);
  });

  it('keeps the security.txt publish route under step-up', () => {
    const guarded = Object.getOwnPropertyNames(SecurityTxtController.prototype).filter((m) =>
      methodGuards(SecurityTxtController, m).includes(StepUpMfaGuard),
    );
    expect(guarded.length).toBeGreaterThan(0);
  });

  it('StepUpMfaGuard rejects a session without a fresh verification', () => {
    const guard = new StepUpMfaGuard();
    const ctx = (session: unknown) => ({ switchToHttp: () => ({ getRequest: () => ({ session }) }) }) as never;
    expect(() => guard.canActivate(ctx({ mfaVerifiedAt: null }))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(ctx({ mfaVerifiedAt: new Date(Date.now() - 11 * 60 * 1000) }))).toThrow(ForbiddenException);
    expect(guard.canActivate(ctx({ mfaVerifiedAt: new Date() }))).toBe(true);
  });
});

describe('GitHub routes require organization membership', () => {
  const orgId = '11111111-1111-4111-8111-111111111111';
  const userId = '22222222-2222-4222-8222-222222222222';

  function service(membership: unknown) {
    const tx = { userMembership: { findFirst: vi.fn().mockResolvedValue(membership) } };
    const prisma = { ...tx, withTenantContext: vi.fn((_org: string, fn: (t: unknown) => unknown) => fn(tx)) } as never;
    return { svc: new AppService(prisma, {} as never), prisma: prisma as { userMembership: { findFirst: ReturnType<typeof vi.fn> } } };
  }

  it('only ORG_OWNER may configure the GitHub PAT (FR-6.4)', async () => {
    const { svc, prisma } = service(null);
    await expect(svc.saveOrgGithub(orgId, { token: 'ghp_x' }, userId)).rejects.toThrow(ForbiddenException);
    const where = prisma.userMembership.findFirst.mock.calls[0][0].where;
    expect(where.role).toEqual({ in: ['ORG_OWNER'] });
  });
});
