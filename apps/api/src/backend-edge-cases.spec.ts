import nodemailer from 'nodemailer';
import { addSessionGraphContexts } from '../test/setup/session-graph-mock.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  HttpStatus,
  NotFoundException,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import {
  computeTotpAtCounter,
  decodeBase32,
  generateTotpCode,
  isValidTotpSecret,
  matchTotpCounter,
  verifyTotpCode,
} from './auth/totp.util.js';
import {
  decryptTotpSecret,
  encryptTotpSecret,
  isTotpSecretEnvelope,
} from './auth/totp-encryption.js';
import { SessionAuthGuard } from './auth/guards/session-auth.guard.js';
import { TenantScopeGuard } from './tenant-scope.guard.js';
import { PrismaExceptionFilter } from './database/prisma-exception.filter.js';
import { AppController } from './app.controller.js';
import { ReportsService } from './reports/reports.service.js';
import { CvssService } from './cvss/cvss.service.js';
import { EmailService } from './email/email.service.js';
import { EmailController } from './email/email.controller.js';
import { AppService } from './app.service.js';
import { RegisterWorkspaceDto } from './auth/dto/register-workspace.dto.js';
import { CompleteOnboardingDto } from './auth/dto/complete-onboarding.dto.js';
import { EstimateBountyDto } from './cvss/dto/estimate-bounty.dto.js';
import { SubmitReportDto } from './reports/dto/submit-report.dto.js';
import { CreateProgramDto } from './app-mutations.dto.js';
import { TransitionReportStateDto } from './reports/dto/transition-report-state.dto.js';

const BASE_KEY = Buffer.alloc(32, 7).toString('base64');
const PREV_KEY = Buffer.alloc(32, 3).toString('base64');

function makeHttpContext(req: Record<string, any>) {
  return {
    getHandler: () => (() => {}),
    getClass: () => class TestController {},
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as any;
}

describe('Backend Security, Protocol & Edge-Case Audit Suite', () => {
  const originalKey = process.env.TOTP_ENCRYPTION_KEY;
  const originalPrevKey = process.env.TOTP_ENCRYPTION_KEY_PREVIOUS;

  beforeEach(() => {
    process.env.TOTP_ENCRYPTION_KEY = BASE_KEY;
    delete process.env.TOTP_ENCRYPTION_KEY_PREVIOUS;
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.TOTP_ENCRYPTION_KEY;
    else process.env.TOTP_ENCRYPTION_KEY = originalKey;
    if (originalPrevKey === undefined) delete process.env.TOTP_ENCRYPTION_KEY_PREVIOUS;
    else process.env.TOTP_ENCRYPTION_KEY_PREVIOUS = originalPrevKey;
  });

  describe('1. RFC 6238 TOTP & AES-256-GCM Encryption Edge Cases', () => {
    const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

    it('accepts +/- 1 time step clock skew and rejects +/- 2 steps', () => {
      const nowMs = 1_760_000_000_000;
      const counter = Math.floor(nowMs / 1000 / 30);
      const key = decodeBase32(secret)!;

      expect(matchTotpCounter(secret, computeTotpAtCounter(key, counter - 1), nowMs)).toBe(counter - 1);
      expect(matchTotpCounter(secret, computeTotpAtCounter(key, counter), nowMs)).toBe(counter);
      expect(matchTotpCounter(secret, computeTotpAtCounter(key, counter + 1), nowMs)).toBe(counter + 1);
      expect(matchTotpCounter(secret, computeTotpAtCounter(key, counter - 2), nowMs)).toBeNull();
      expect(matchTotpCounter(secret, computeTotpAtCounter(key, counter + 2), nowMs)).toBeNull();
    });

    it('normalizes lowercase/spaced/padded Base32 secrets and rejects malformed OTP inputs', () => {
      const nowMs = 1_760_000_000_000;
      const code = generateTotpCode(secret, nowMs);
      expect(verifyTotpCode('jbsw y3dp ehpk 3pxp jbsw y3dp ehpk 3pxp====', ` ${code.slice(0, 3)} ${code.slice(3)} `, nowMs)).toBe(true);
      expect(verifyTotpCode(secret, '12345', nowMs)).toBe(false);
      expect(verifyTotpCode(secret, '1234567', nowMs)).toBe(false);
      expect(verifyTotpCode(secret, '12a456', nowMs)).toBe(false);
      expect(verifyTotpCode(secret, '', nowMs)).toBe(false);
      expect(verifyTotpCode(null, code, nowMs)).toBe(false);
      expect(isValidTotpSecret('INVALID!@#$')).toBe(false);
    });

    it('rejects 1-bit tampered IV, auth tag, or ciphertext and supports zero-downtime key rotation', () => {
      const env = encryptTotpSecret(secret);
      expect(isTotpSecretEnvelope(env)).toBe(true);
      expect(decryptTotpSecret(env)).toBe(secret);

      const parts = env.split('.');
      const flipFirstByte = (b64u: string) => {
        const buf = Buffer.from(b64u, 'base64url');
        buf[0] ^= 0x01;
        return buf.toString('base64url');
      };
      // Tamper IV, auth tag, and ciphertext deterministically by 1 bit
      expect(() => decryptTotpSecret([parts[0], flipFirstByte(parts[1]), parts[2], parts[3]].join('.'))).toThrow();
      expect(() => decryptTotpSecret([parts[0], parts[1], flipFirstByte(parts[2]), parts[3]].join('.'))).toThrow();
      expect(() => decryptTotpSecret([parts[0], parts[1], parts[2], flipFirstByte(parts[3])].join('.'))).toThrow();
      // Wrong version prefix
      expect(() => decryptTotpSecret(['v2', parts[1], parts[2], parts[3]].join('.'))).toThrow();

      // Rotate key: encrypt with PREV_KEY, decrypt with active BASE_KEY + fallback PREV_KEY
      process.env.TOTP_ENCRYPTION_KEY = PREV_KEY;
      const oldEnvelope = encryptTotpSecret(secret);
      process.env.TOTP_ENCRYPTION_KEY = BASE_KEY;
      process.env.TOTP_ENCRYPTION_KEY_PREVIOUS = PREV_KEY;
      expect(decryptTotpSecret(oldEnvelope)).toBe(secret);

      // Invalid key length fails closed
      process.env.TOTP_ENCRYPTION_KEY = Buffer.alloc(16, 1).toString('base64');
      expect(() => encryptTotpSecret(secret)).toThrow(/32 bytes/);
    });
  });

  describe('2. SessionAuthGuard & TenantScopeGuard Security Edge Cases', () => {
    it('strips passwordHash & totpSecretCipher from request.user, filters inactive memberships, and deletes expired sessions', async () => {
      const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) } as unknown as Reflector;
      const deleteSpy = vi.fn().mockRejectedValue(new Error('transient db lock'));
      const prisma = {
        session: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'sess-expired',
            expiresAt: new Date(Date.now() - 1000),
            user: { id: 'u-1', memberships: [], assignedPrograms: [] },
          }),
          delete: deleteSpy,
        },
      } as any;

      addSessionGraphContexts(prisma);
      const guard = new SessionAuthGuard(reflector, prisma);
      await expect(
        guard.canActivate(makeHttpContext({ headers: { authorization: 'BeArEr tok123' }, cookies: {} })),
      ).rejects.toThrow(UnauthorizedException);
      expect(deleteSpy).toHaveBeenCalledWith({ where: { id: 'sess-expired' } });

      // Valid session strips secrets and drops INACTIVE memberships
      prisma.session.findUnique.mockResolvedValue({
        id: 'sess-ok',
        expiresAt: new Date(Date.now() + 60_000),
        user: {
          id: 'u-1',
          email: 'a@b.com',
          passwordHash: '$argon2id$secret',
          totpSecretCipher: 'v1.secret',
          memberships: [
            { organizationId: 'org-1', status: 'ACTIVE', role: 'ORG_OWNER', organization: { id: 'org-1', slug: 'acme' } },
            { organizationId: 'org-2', status: 'INACTIVE', role: 'ORG_ADMIN', organization: { id: 'org-2', slug: 'old' } },
          ],
          assignedPrograms: [
            { programId: 'p-1', isActive: true },
            { programId: 'p-2', isActive: false },
          ],
        },
      });
      const req: Record<string, any> = {
        headers: { authorization: 'Bearer   ', 'x-organization-id': 'acme' },
        cookies: { caulvyn_session: 'cookie-token-val' },
      };
      expect(await guard.canActivate(makeHttpContext(req))).toBe(true);
      expect(req.user.passwordHash).toBeUndefined();
      expect(req.user.totpSecretCipher).toBeUndefined();
      expect(req.user.memberships).toHaveLength(1);
      expect(req.user.assignedPrograms).toHaveLength(1);
      expect(req.organization.id).toBe('org-1');
    });

    it('blocks conflicting org identifiers, ORG_READONLY writes on all mutating verbs, and non-UUID defender IDs', async () => {
      const reflector = { getAllAndOverride: vi.fn().mockReturnValue(false) } as unknown as Reflector;
      const orgId = '11111111-1111-4111-8111-111111111111';
      const otherOrgId = '22222222-2222-4222-8222-222222222222';
      const prisma: any = {
        organization: { findUnique: vi.fn().mockResolvedValue({ id: orgId, slug: 'acme' }) },
        programDefender: { findUnique: vi.fn() },
      };
      prisma.withTenantContext = vi.fn(async (_orgId: string, fn: (tx: any) => Promise<any>) => fn(prisma));
      const guard = new TenantScopeGuard(prisma, reflector);

      // Conflicting org header vs body
      await expect(
        guard.canActivate(
          makeHttpContext({
            method: 'POST',
            baseUrl: '/api',
            route: { path: '/v1/reports' },
            headers: { 'x-organization-id': orgId },
            body: { organizationId: otherOrgId },
            query: {},
            params: {},
            user: { id: 'u-1', memberships: [{ organizationId: orgId, status: 'ACTIVE', role: 'ORG_OWNER' }] },
          }),
        ),
      ).rejects.toThrow(ForbiddenException);

      // ORG_READONLY blocked on POST, PUT, PATCH, DELETE; allowed on GET
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        await expect(
          guard.canActivate(
            makeHttpContext({
              method,
              baseUrl: '/api',
              route: { path: '/v1/reports' },
              headers: { 'x-organization-id': orgId },
              body: {},
              query: {},
              params: {},
              user: { id: 'u-ro', memberships: [{ organizationId: orgId, status: 'ACTIVE', role: 'ORG_READONLY' }] },
            }),
          ),
        ).rejects.toThrow(/Read-only/i);
      }

      expect(
        await guard.canActivate(
          makeHttpContext({
            method: 'GET',
            baseUrl: '/api',
            route: { path: '/v1/reports' },
            headers: { 'x-organization-id': orgId },
            body: {},
            query: {},
            params: {},
            user: { id: 'u-ro', memberships: [{ organizationId: orgId, status: 'ACTIVE', role: 'ORG_READONLY' }] },
          }),
        ),
      ).toBe(true);

      // Non-UUID defender ID rejected fail-closed without querying Prisma
      await expect(
        guard.canActivate(
          makeHttpContext({
            method: 'DELETE',
            baseUrl: '/api',
            route: { path: '/v1/defenders/:id' },
            headers: { 'x-organization-id': orgId },
            body: {},
            query: {},
            params: { id: 'not-a-uuid' },
            user: { id: 'u-1', memberships: [{ organizationId: orgId, status: 'ACTIVE', role: 'ORG_OWNER' }] },
          }),
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.programDefender.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('3. Global ValidationPipe Whitelist & Mass-Assignment Protection', () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    });

    it('does not implicitly coerce string "false" to boolean true (E2) and validates EstimateBountyDto (E3)', async () => {
      await expect(
        pipe.transform(
          { targetState: 'VERIFIED_INTERNAL', expectedStateVersion: 3, verifierAuthoredFix: 'false' },
          { type: 'body', metatype: TransitionReportStateDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          { vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H', programId: 'not-a-uuid' },
          { type: 'body', metatype: EstimateBountyDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          { vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H', extra: 'nope' },
          { type: 'body', metatype: EstimateBountyDto },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('rejects mass-assignment fields (role, domainVerified, isAdmin) on DTOs', async () => {
      await expect(
        pipe.transform(
          {
            organizationId: '11111111-1111-4111-8111-111111111111',
            domainVerified: true,
          },
          { type: 'body', metatype: CompleteOnboardingDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          {
            email: 'owner@acme.com',
            password: 'StrongPassword123!',
            orgName: 'Acme',
            slug: 'acme',
            role: 'SUPERADMIN',
          },
          { type: 'body', metatype: RegisterWorkspaceDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          {
            slug: 'prog',
            name: 'Prog',
            isAdmin: true,
          },
          { type: 'body', metatype: CreateProgramDto },
        ),
      ).rejects.toThrow(BadRequestException);

      await expect(
        pipe.transform(
          {
            organizationId: 'not-a-uuid',
            programId: 'not-a-uuid',
            operationalLabel: 'INVALID_LABEL',
            assetScope: '',
            titleCiphertext: '',
            encryptedPayload: '',
            payloadBodySha256: 'short',
          },
          { type: 'body', metatype: SubmitReportDto },
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('4. RFC 9116 security.txt CRLF & Path-Traversal Sanitization', () => {
    it('takes nothing from the request for the platform security.txt', () => {
      // The contact comes from settings and is checked there: see app.controller.spec.ts.
      expect(AppController.prototype.getWellKnownSecurityTxt).toHaveLength(0);
    });
  });

  describe('5. PrismaExceptionFilter Error Mapping & Leak Prevention', () => {
    const filter = new PrismaExceptionFilter();
    const runFilter = (err: any) => {
      const json = vi.fn();
      const status = vi.fn().mockReturnValue({ json });
      const host = { switchToHttp: () => ({ getResponse: () => ({ status }) }) } as any;
      filter.catch(err, host);
      return { status: status.mock.calls[0]?.[0], body: json.mock.calls[0]?.[0] };
    };

    it('maps P2002 -> 409, P1001/P1002/P1003 & InitError -> 503, unknown -> 500 without leaking raw SQL', () => {
      const dup = new Prisma.PrismaClientKnownRequestError('Unique constraint failed on raw SQL', {
        code: 'P2002',
        clientVersion: '6.19.3',
        meta: { target: ['email'] },
      });
      expect(runFilter(dup)).toEqual({
        status: HttpStatus.CONFLICT,
        body: expect.objectContaining({ statusCode: 409, message: expect.stringContaining('email') }),
      });

      for (const code of ['P1001', 'P1002', 'P1003']) {
        const unavail = new Prisma.PrismaClientKnownRequestError('connection refused', {
          code,
          clientVersion: '6.19.3',
        });
        expect(runFilter(unavail).status).toBe(HttpStatus.SERVICE_UNAVAILABLE);
      }

      const initErr = new Prisma.PrismaClientInitializationError('pg down', '6.19.3');
      expect(runFilter(initErr).status).toBe(HttpStatus.SERVICE_UNAVAILABLE);

      const unknown = new Prisma.PrismaClientKnownRequestError('SELECT * FROM secret_table failed', {
        code: 'P2025',
        clientVersion: '6.19.3',
      });
      const res = runFilter(unknown);
      expect(res.status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
      expect(res.body.message).not.toContain('secret_table');
    });
  });

  describe('6. ReportsService & EmailService Fail-Closed Boundaries', () => {
    it('rejects INVITE_ONLY or un-onboarded programs and fails closed when organizationId is absent', async () => {
      const prisma = {
        program: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'p-1',
            visibility: 'PUBLIC',
            organization: { id: 'o-1', name: 'Acme', slug: 'acme', onboardingCompletedAt: null },
          }),
        },
        report: { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
      } as any;
      // Audit stub: report writes refuse without an audit ledger, which would mask the checks under test.
      const svc = new ReportsService(prisma, new CvssService(prisma), { appendEvent: async () => ({}) } as any);

      await expect(
        svc.submitReport({
          organizationId: '11111111-1111-4111-8111-111111111111',
          programId: '22222222-2222-4222-8222-222222222222',
          submissionSessionToken: 'sess-1',
          recipientSetVersion: 1,
          operationalLabel: 'INJECTION_VULNERABILITY' as any,
          assetScope: 'api.acme.com',
          titleCiphertext: '-----BEGIN PGP MESSAGE-----',
          encryptedPayload: '-----BEGIN PGP MESSAGE-----',
          payloadBodySha256: 'a'.repeat(64),
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(svc.getReportById('r-1', undefined)).rejects.toThrow(NotFoundException);
      await expect(svc.listReports(undefined)).rejects.toThrow(ForbiddenException);
    });

    it('preserves ORG_OWNER role without downgrading when inviting an existing owner to a program', async () => {
      // Mail credentials are stripped and createTransport is blocked by
      // test/setup/no-live-smtp.ts; assert both so this test can never reach a live server.
      const transportSpy = vi.mocked(nodemailer.createTransport);
      expect(process.env.EMAIL_HOST ?? process.env.SMTP_HOST ?? process.env.GMAIL_USER).toBeUndefined();
      try {
        const upsertSpy = vi.fn().mockResolvedValue({});
        const prisma: any = {
          userMembership: {
            findFirst: vi.fn().mockResolvedValue({ userId: 'u-admin', role: 'ORG_OWNER', status: 'ACTIVE' }),
            findUnique: vi.fn().mockResolvedValue({ role: 'ORG_OWNER', status: 'ACTIVE' }),
            upsert: upsertSpy,
          },
          program: {
            findFirst: vi.fn().mockResolvedValue({ id: 'p-1', organizationId: 'o-1', name: 'Core', slug: 'core' }),
          },
          user: {
            findUnique: vi.fn().mockResolvedValue({ id: 'u-owner', email: 'owner@acme.com' }),
          },
          programDefender: { upsert: vi.fn().mockResolvedValue({}) },
          programInvitation: { create: vi.fn().mockResolvedValue({}) },
          notificationOutbox: { create: vi.fn().mockResolvedValue({}) },
        };
        prisma.withTenantContext = vi.fn(async (_orgId: string, fn: (tx: any) => Promise<any>) => fn(prisma));
        const emailSvc = new EmailService(prisma);

        const res = await emailSvc.sendProgramInvitation(
          { email: 'owner@acme.com', programSlug: 'core', programName: 'Core', role: 'TRIAGER' },
          'u-admin',
          'o-1',
        );
        expect(res.success).toBe(true);
        expect(res.directAccepted).toBe(true);
        expect(upsertSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            update: expect.objectContaining({ role: 'ORG_OWNER', status: 'ACTIVE' }),
          }),
        );
        expect(transportSpy).not.toHaveBeenCalled();
      } finally {
        transportSpy.mockClear();
      }
    });

    it('clamps EmailController.getOutbox limit to [1, 100] (E4), blocks LIKE wildcards in findReport (E5), and retries P2002 displayId collisions (E6)', async () => {
      const getOutboxSpy = vi.fn().mockResolvedValue([]);
      const emailCtrl = new EmailController({ getOutboxMessages: getOutboxSpy } as any);
      await emailCtrl.getOutbox('u-1', 'o-1', '-5');
      expect(getOutboxSpy).toHaveBeenLastCalledWith(1, 'u-1', 'o-1');
      await emailCtrl.getOutbox('u-1', 'o-1', '99999');
      expect(getOutboxSpy).toHaveBeenLastCalledWith(100, 'u-1', 'o-1');
      await emailCtrl.getOutbox('u-1', 'o-1', 'NaN');
      expect(getOutboxSpy).toHaveBeenLastCalledWith(20, 'u-1', 'o-1');

      const queryRawSpy = vi.fn();
      const createSpy = vi
        .fn()
        .mockRejectedValueOnce({ code: 'P2002' })
        .mockResolvedValueOnce({
          id: 'rep-uuid-2',
          displayId: 'CORE-03',
          titleCiphertext: 'SQLi',
          encryptedPayload: 'enc',
          assetScope: 'api.acme.com',
          assignedDefenderId: null,
          assignedDefender: null,
          program: { slug: 'core' },
          createdAt: new Date(),
        });
      const mockPrisma: any = {
        report: {
          findFirst: vi.fn().mockResolvedValue(null),
          count: vi.fn().mockResolvedValue(1),
          create: createSpy,
        },
        program: { findFirst: vi.fn().mockResolvedValue({ id: 'p-1', name: 'Core', slug: 'core' }) },
        programDefender: { findFirst: vi.fn().mockResolvedValue(null) },
        $queryRawUnsafe: queryRawSpy,
      };
      mockPrisma.withTenantContext = vi.fn(async (_orgId: string, fn: (tx: any) => Promise<any>) => fn(mockPrisma));
      const appSvc = new AppService(mockPrisma, { appendEvent: vi.fn().mockResolvedValue({}) } as any);

      // E5: SQL LIKE wildcards must never trigger $queryRawUnsafe
      await appSvc.findReport('______', '11111111-1111-4111-8111-111111111111');
      await appSvc.findReport('%%%%%%', '11111111-1111-4111-8111-111111111111');
      expect(queryRawSpy).not.toHaveBeenCalled();

      // E6: P2002 displayId collision retries with incremented seq instead of dropping to memory
      const created = await appSvc.createReport({
        organizationId: '11111111-1111-4111-8111-111111111111',
        programSlug: 'core',
        title: 'SQLi',
        summary: 'enc',
      });
      expect(createSpy).toHaveBeenCalledTimes(2);
      expect(created.report.id).toBe('CORE-03');
    });
  });
});
