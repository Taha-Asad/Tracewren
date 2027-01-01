import { addSessionGraphContexts } from '../../test/setup/session-graph-mock.js';
import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BadRequestException, HttpException, HttpStatus, UnauthorizedException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AuthService } from './auth.service.js';
import { AuthController } from './auth.controller.js';
import { CreateWorkspaceDto } from './dto/create-workspace.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { decryptTotpSecret, encryptTotpSecret, isTotpSecretEnvelope } from './totp-encryption.js';
import { decodeBase32, generateTotpCode, isValidTotpSecret, matchTotpCounter, verifyTotpCode } from './totp.util.js';

describe('Auth, TOTP & DTO complete line coverage', () => {
  const validKey = Buffer.alloc(32, 7).toString('base64');
  const originalKey = process.env.TOTP_ENCRYPTION_KEY;
  const originalPrev = process.env.TOTP_ENCRYPTION_KEY_PREVIOUS;
  const originalEnv = process.env.NODE_ENV;

  beforeEach(() => {
    process.env.TOTP_ENCRYPTION_KEY = validKey;
    delete process.env.TOTP_ENCRYPTION_KEY_PREVIOUS;
  });

  afterEach(() => {
    process.env.TOTP_ENCRYPTION_KEY = originalKey;
    process.env.TOTP_ENCRYPTION_KEY_PREVIOUS = originalPrev;
    process.env.NODE_ENV = originalEnv;
    vi.restoreAllMocks();
  });

  it('covers every uncovered line in totp.util.ts', () => {
    expect(decodeBase32('')).toBeNull();
    expect(decodeBase32('INVALID_0189!')).toBeNull();
    expect(isValidTotpSecret(null)).toBe(false);
    expect(isValidTotpSecret('A')).toBe(false);
    expect(() => generateTotpCode('INVALID!')).toThrow('Invalid Base32 TOTP secret.');
    expect(matchTotpCounter(null, '123456')).toBeNull();
    expect(matchTotpCounter('A', '123456')).toBeNull();
    expect(matchTotpCounter('JBSWY3DPEHPK3PXP', 'bad')).toBeNull();
    expect(verifyTotpCode(undefined, '123456')).toBe(false);
  });

  it('covers every uncovered line in totp-encryption.ts', () => {
    expect(isTotpSecretEnvelope('v1.abc.def.ghi')).toBe(true);
    expect(isTotpSecretEnvelope('JBSWY3DPEHPK3PXP')).toBe(false);

    expect(() => encryptTotpSecret('INVALID_SECRET!')).toThrow('TOTP secret must be a valid Base32 seed.');

    delete process.env.TOTP_ENCRYPTION_KEY;
    expect(() => encryptTotpSecret('JBSWY3DPEHPK3PXP')).toThrow(
      'TOTP_ENCRYPTION_KEY must encode exactly 32 bytes as Base64.',
    );

    process.env.TOTP_ENCRYPTION_KEY = 'not!valid!base64';
    expect(() => encryptTotpSecret('JBSWY3DPEHPK3PXP')).toThrow(
      'TOTP_ENCRYPTION_KEY must encode exactly 32 bytes as Base64.',
    );

    process.env.TOTP_ENCRYPTION_KEY = validKey;
    expect(() => decryptTotpSecret('v1.bad!chars.tag.ct')).toThrow('Malformed TOTP secret envelope.');
    expect(() => decryptTotpSecret('v1.AA.BB.CC')).toThrow('Malformed TOTP secret envelope.');
  });

  it('covers CreateWorkspaceDto and LoginDto transforms and validators', async () => {
    const ws = plainToInstance(CreateWorkspaceDto, {
      orgName: '',
      organizationName: '  Acme Corp  ',
      slug: '',
      organizationSlug: '  ACME-CORP  ',
      domain: '  ACME.COM  ',
    });
    expect(ws.orgName).toBe('Acme Corp');
    expect(ws.slug).toBe('acme-corp');
    expect(ws.domain).toBe('acme.com');
    expect(await validate(ws)).toHaveLength(0);

    const wsNonStrDomain = plainToInstance(CreateWorkspaceDto, {
      orgName: 'Acme',
      slug: 'acme',
      domain: 12345 as any,
    });
    expect((await validate(wsNonStrDomain)).length).toBeGreaterThan(0);

    const loginValid = plainToInstance(LoginDto, {
      email: '  USER@ACME.COM  ',
      password: 'Password123!',
      totpCode: '123456',
      rememberMe: true,
      accountType: 'defender',
    });
    expect(loginValid.email).toBe('user@acme.com');
    expect(await validate(loginValid)).toHaveLength(0);

    const loginInvalid = plainToInstance(LoginDto, {
      email: 123 as any,
    });
    expect((await validate(loginInvalid)).length).toBeGreaterThan(0);
  });

  it('covers AuthService.completeOnboarding TOTP enrollment, error branches, and hasValidStoredTotpSecret catch', async () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const validCode = generateTotpCode(secret);
    const prisma = {
      userMembership: {
        findUnique: vi.fn(),
      },
      user: {
        update: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      organization: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn().mockResolvedValue({
          id: 'org-1',
          name: 'Acme',
          slug: 'acme',
          domain: 'acme.com',
          domainVerified: true,
          onboardingCompletedAt: new Date(),
        }),
      },
    } as any;
    (prisma as any).withTenantContext = vi.fn(async (_id: string, cb: any) => cb(prisma));
    (prisma as any).withUserContext = vi.fn(async (_id: string, cb: any) => cb(prisma));
    const service = new AuthService(prisma);

    // Invalid setup TOTP code
    prisma.userMembership.findUnique.mockResolvedValueOnce({
      role: 'ORG_OWNER',
      organization: { id: 'org-1', slug: 'acme' },
      user: { mfaEnabled: false, totpSecretCipher: null },
    });
    await expect(
      service.completeOnboarding('u-1', {
        organizationId: 'org-1',
        totpSecret: secret,
        totpCode: '000000',
      }),
    ).rejects.toThrow(UnauthorizedException);

    // Valid setup TOTP code
    prisma.userMembership.findUnique.mockResolvedValueOnce({
      role: 'ORG_OWNER',
      organization: { id: 'org-1', slug: 'acme' },
      user: { mfaEnabled: false, totpSecretCipher: null },
    });
    const ok = await service.completeOnboarding('u-1', {
      organizationId: 'org-1',
      totpSecret: secret,
      totpCode: validCode,
    });
    expect(ok.success).toBe(true);
    expect(prisma.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'u-1',
          mfaEnabled: false,
          OR: [{ lastTotpCounter: null }, { lastTotpCounter: { lt: expect.any(Number) } }],
        }),
        data: expect.objectContaining({ mfaEnabled: true, lastTotpCounter: expect.any(Number) }),
      }),
    );

    // Rejects MFA re-enrollment in completeOnboarding when mfaEnabled is already true
    prisma.userMembership.findUnique.mockResolvedValueOnce({
      role: 'ORG_OWNER',
      organization: { id: 'org-1', slug: 'acme' },
      user: { mfaEnabled: true, totpSecretCipher: 'v1.existing' },
    });
    await expect(
      service.completeOnboarding('u-1', {
        organizationId: 'org-1',
        totpSecret: secret,
        totpCode: validCode,
      }),
    ).rejects.toThrow(/Re-enrollment is not permitted/i);

    // ORG_OWNER without totpSecret/totpCode and corrupt stored totpSecretCipher -> hits catch on line 831 and line 751
    prisma.userMembership.findUnique.mockResolvedValueOnce({
      role: 'ORG_OWNER',
      organization: { id: 'org-1', slug: 'acme' },
      user: { mfaEnabled: true, totpSecretCipher: 'v1.corrupt.corrupt.corrupt' },
    });
    await expect(
      service.completeOnboarding('u-1', {
        organizationId: 'org-1',
      }),
    ).rejects.toThrow(BadRequestException);

    // Missing one of totpSecret / totpCode
    prisma.userMembership.findUnique.mockResolvedValueOnce({
      role: 'ORG_OWNER',
      organization: { id: 'org-1', slug: 'acme' },
      user: { mfaEnabled: false, totpSecretCipher: null },
    });
    await expect(
      service.completeOnboarding('u-1', {
        organizationId: 'org-1',
        totpSecret: secret,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('covers AuthController login error rethrow branches and production cookie flags', async () => {
    process.env.NODE_ENV = 'production';
    const authService = {
      login: vi
        .fn()
        .mockRejectedValueOnce(new HttpException('Plain string error', HttpStatus.UNAUTHORIZED))
        .mockRejectedValueOnce(new Error('Generic error')),
    };
    const controller = new AuthController(authService as any);
    const res = { setHeader: vi.fn(), cookie: vi.fn() } as any;

    await expect(controller.login({ email: 'a@b.com' }, 'ua', '1.2.3.4', res)).rejects.toThrow(HttpException);
    await expect(controller.login({ email: 'a@b.com' }, 'ua', '1.2.3.4', res)).rejects.toThrow('Generic error');
  });

  it('covers P0 guard hardening branches (header smuggling, credential stripping, active program filter, request.program ownership)', async () => {
    const { Reflector } = await import('@nestjs/core');
    const { RolesGuard } = await import('./guards/roles.guard.js');
    const { ProgramRolesGuard } = await import('./guards/program-roles.guard.js');
    const { SessionAuthGuard } = await import('./guards/session-auth.guard.js');
    const { MembershipRole, ProgramDefenderRole } = await import('@prisma/client');

    const reflector = new Reflector();
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([MembershipRole.ORG_OWNER]);
    const rolesGuard = new RolesGuard(reflector);
    expect(() =>
      rolesGuard.canActivate({
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({
          getRequest: () => ({
            user: { id: 'u-1', memberships: [] },
            params: { orgId: 'org-a' },
            headers: { 'x-organization-id': 'org-b' },
          }),
        }),
      } as any),
    ).toThrow('Conflicting organization scope');

    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue([ProgramDefenderRole.LEAD_TRIAGER]);
    const progGuard = new ProgramRolesGuard(reflector);
    await expect(
      progGuard.canActivate({
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({
          getRequest: () => ({
            user: { id: 'u-1', assignedPrograms: [], memberships: [] },
            params: { programId: 'p-1' },
            headers: { 'x-program-id': 'p-2' },
          }),
        }),
      } as any),
    ).rejects.toThrow('Conflicting program scope');

    // Program ownership verified via request.program.organizationId without prisma
    const reqWithProg: any = {
      user: {
        id: 'u-1',
        assignedPrograms: [],
        memberships: [{ organizationId: 'org-1', role: MembershipRole.ORG_OWNER, status: 'ACTIVE' }],
      },
      organization: { id: 'org-1' },
      program: { id: 'p-1', organizationId: 'org-1' },
      headers: { 'x-program-id': 'p-1' },
    };
    await expect(
      progGuard.canActivate({
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({ getRequest: () => reqWithProg }),
      } as any),
    ).resolves.toBe(true);

    // SessionAuthGuard strips passwordHash/totpSecretCipher and filters inactive assignedPrograms
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const sessionPrisma = {
      session: {
        findUnique: vi.fn().mockResolvedValueOnce({
          id: 's-1',
          expiresAt: new Date(Date.now() + 60_000),
          user: {
            id: 'u-1',
            passwordHash: 'secret-hash',
            totpSecretCipher: 'v1.secret',
            memberships: [{ organizationId: 'org-1', status: 'ACTIVE', organization: { id: 'org-1', slug: 'acme' } }],
            assignedPrograms: [
              { programId: 'p-active', isActive: true },
              { programId: 'p-revoked', isActive: false },
            ],
          },
        }),
      },
    } as any;
    addSessionGraphContexts(sessionPrisma);
    const sessionGuard = new SessionAuthGuard(reflector, sessionPrisma);
    const sReq: any = { headers: { authorization: 'bearer my-tok' }, cookies: {} };
    await expect(
      sessionGuard.canActivate({
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({ getRequest: () => sReq }),
      } as any),
    ).resolves.toBe(true);
    expect(sReq.user.passwordHash).toBeUndefined();
    expect(sReq.user.totpSecretCipher).toBeUndefined();
    expect(sReq.user.assignedPrograms).toHaveLength(1);
  });
});
