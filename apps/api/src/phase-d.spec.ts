import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { OperationalLabel, SubmissionSessionStatus } from '@prisma/client';
import { createHash } from 'node:crypto';
import * as openpgp from 'openpgp';
import { ReportsService } from './reports/reports.service.js';
import { CvssService } from './cvss/cvss.service.js';
import { parseOpenPgpV6EncryptedMessage, verifyCloudflareTurnstile } from './crypto/openpgp-envelope.helper.js';
import { AuthService } from './auth/auth.service.js';

// Audit ledger stub: report writes now refuse to run without one (fail-closed requireAudit).
const auditStub: any = { appendEvent: async () => ({}) };


const ORG_ID = '11111111-1111-4111-8111-111111111111';
const PROG_ID = '22222222-2222-4222-8222-222222222222';
const DEFENDER_ID = '33333333-3333-4333-8333-333333333333';
const MEMBER_ID = '44444444-4444-4444-8444-444444444444';

describe('Phase D — Guest Intake (BYP-003 / UC-01 / FR-1.6) & Onboarding Recovery Key (FR-3.6)', () => {
  let recoveryPub: string;
  let defenderPub: string;
  let defenderFp: string;
  let guestPub: string;
  let guestPriv: string;
  let encryptedTitle: string;
  let encryptedBody: string;
  let bodySha256: string;

  beforeAll(async () => {
    const v6Cfg: openpgp.PartialConfig = { v6Keys: true, aeadProtect: true };
    const [rec, def, gst] = await Promise.all([
      openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'Recovery', email: 'rec@acme.com' }], format: 'armored', config: v6Cfg }),
      openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'Defender', email: 'def@acme.com' }], format: 'armored', config: v6Cfg }),
      openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'Guest', email: 'guest@anon.invalid' }], format: 'armored', config: v6Cfg }),
    ]);
    recoveryPub = rec.publicKey;
    defenderPub = def.publicKey;
    defenderFp = (await openpgp.readKey({ armoredKey: def.publicKey })).getFingerprint().toLowerCase();
    guestPub = gst.publicKey;
    guestPriv = gst.privateKey;

    const keys = await Promise.all([
      openpgp.readKey({ armoredKey: recoveryPub }),
      openpgp.readKey({ armoredKey: defenderPub }),
      openpgp.readKey({ armoredKey: guestPub }),
    ]);
    encryptedTitle = String(
      await openpgp.encrypt({
        message: await openpgp.createMessage({ text: 'IDOR in /api/v1/billing' }),
        encryptionKeys: keys,
        format: 'armored',
        config: v6Cfg,
      }),
    );
    encryptedBody = String(
      await openpgp.encrypt({
        message: await openpgp.createMessage({ text: 'PoC: GET /api/v1/billing/other-tenant' }),
        encryptionKeys: keys,
        format: 'armored',
        config: v6Cfg,
      }),
    );
    bodySha256 = parseOpenPgpV6EncryptedMessage(encryptedBody).seipdv2BodySha256;
  });

  afterEach(() => {
    delete process.env.TURNSTILE_SECRET_KEY;
    vi.restoreAllMocks();
  });

  it('enforces Cloudflare Turnstile fail-closed validation and creates SubmissionSession inside withTenantContext', async () => {
    delete process.env.TURNSTILE_SECRET_KEY;
    await expect(verifyCloudflareTurnstile('')).rejects.toThrow(BadRequestException);
    await expect(verifyCloudflareTurnstile('invalid-token')).rejects.toThrow(ForbiddenException);

    // Configured TURNSTILE_SECRET_KEY calls siteverify and rejects success: false
    process.env.TURNSTILE_SECRET_KEY = 'secret-test-key';
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 200 }));
    await expect(verifyCloudflareTurnstile('bad-live-token', '1.2.3.4')).rejects.toThrow(ForbiddenException);

    // Valid Turnstile creates OPEN SubmissionSession inside withTenantContext
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }));
    const prisma: any = {
      program: {
        findFirst: vi.fn().mockResolvedValue({
          id: PROG_ID,
          organizationId: ORG_ID,
          visibility: 'PUBLIC',
          recipientSetVersion: 2,
          organization: { id: ORG_ID, slug: 'acme', onboardingCompletedAt: new Date() },
        }),
      },
      submissionSession: {
        create: vi.fn().mockImplementation(async ({ data }: any) => ({ id: 'sess-1', ...data })),
      },
    };
    prisma.withTenantContext = vi.fn(async (_orgId: string, fn: any) => fn(prisma));
    const svc = new ReportsService(prisma, new CvssService(), auditStub);

    const session = await svc.createSubmissionSession({
      organizationId: ORG_ID,
      programId: PROG_ID,
      turnstileToken: 'good-live-token',
    });
    expect(session.sessionToken).toMatch(/^[0-9a-f]{64}$/);
    expect(session.recipientSetVersion).toBe(2);
    expect(prisma.withTenantContext).toHaveBeenCalledWith(ORG_ID, expect.any(Function));
  });

  it('rejects unencrypted payloads, expired/reused sessions, CoI org members, stale recipientSetVersion, and missing recipients (BYP-003)', async () => {
    const baseDto = {
      organizationId: ORG_ID,
      programId: PROG_ID,
      submissionSessionToken: 'tok-open-1',
      recipientSetVersion: 2,
      assetScope: 'api.acme.com',
      operationalLabel: OperationalLabel.AUTHENTICATION_BYPASS,
      titleCiphertext: encryptedTitle,
      encryptedPayload: encryptedBody,
      payloadBodySha256: bodySha256,
      guestPublicKey: guestPub,
    };

    const makePrisma = (overrides: any = {}) => {
      const p: any = {
        session: { findUnique: vi.fn().mockResolvedValue(null) },
        userMembership: { findFirst: vi.fn().mockResolvedValue(null) },
        submissionSession: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'ss-1',
            sessionToken: 'tok-open-1',
            status: SubmissionSessionStatus.OPEN,
            expiresAt: new Date(Date.now() + 10 * 60_000),
            requestDigestSha256: null,
            cachedResponseJson: null,
          }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        program: {
          findFirst: vi.fn().mockResolvedValue({
            id: PROG_ID,
            organizationId: ORG_ID,
            visibility: 'PUBLIC',
            recipientSetVersion: 2,
            recoveryPublicKey: recoveryPub,
            organization: { id: ORG_ID, name: 'Acme', slug: 'acme', onboardingCompletedAt: new Date() },
          }),
        },
        programDefender: {
          findMany: vi.fn().mockResolvedValue([
            { userId: DEFENDER_ID, user: { keys: [{ fingerprint: defenderFp, publicKeyArmor: defenderPub }] } },
          ]),
        },
        report: {
          create: vi.fn().mockImplementation(async ({ data }: any) => ({ ...data, createdAt: new Date() })),
        },
        reportRecipient: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
        ...overrides,
      };
      p.withTenantContext = vi.fn(async (_orgId: string, fn: any) => fn(p));
      return p;
    };

    const svc = new ReportsService(makePrisma(), new CvssService(), auditStub);

    // 1. Plaintext payload rejected
    await expect(svc.submitReport({ ...baseDto, encryptedPayload: 'not-pgp-plaintext' })).rejects.toThrow(BadRequestException);

    // 2. Mismatched payloadBodySha256 rejected
    await expect(svc.submitReport({ ...baseDto, payloadBodySha256: '0'.repeat(64) })).rejects.toThrow(BadRequestException);

    // 3. Spoofed hunterId without session rejected
    await expect(svc.submitReport({ ...baseDto, hunterId: MEMBER_ID })).rejects.toThrow(ForbiddenException);

    // 4. Conflict of Interest: authenticated active org member blocked with 403
    const memberToken = 'member-session-token';
    const memberPrisma = makePrisma({
      session: {
        findUnique: vi.fn().mockResolvedValue({ userId: MEMBER_ID, expiresAt: new Date(Date.now() + 60_000) }),
      },
      userMembership: { findFirst: vi.fn().mockResolvedValue({ userId: MEMBER_ID }) },
      // The signed-in researcher's own registered key (the fixture payload is encrypted to it).
      userKey: { findFirst: vi.fn().mockResolvedValue({ id: 'key-member', publicKeyArmor: guestPub }) },
    });
    const { guestPublicKey: _guestKey, ...signedInDto } = baseDto;
    await expect(new ReportsService(memberPrisma, new CvssService(), auditStub).submitReport(baseDto, memberToken)).rejects.toThrow(
      /CONFLICT_OF_INTEREST/i,
    );
    await expect(new ReportsService(memberPrisma, new CvssService(), auditStub).submitReport(signedInDto as any, memberToken)).rejects.toThrow(
      /CONFLICT_OF_INTEREST/i,
    );

    // 5. Expired SubmissionSession rejected
    const expiredPrisma = makePrisma({
      submissionSession: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'ss-exp',
          status: SubmissionSessionStatus.OPEN,
          expiresAt: new Date(Date.now() - 1000),
        }),
      },
    });
    await expect(new ReportsService(expiredPrisma, new CvssService(), auditStub).submitReport(baseDto)).rejects.toThrow(/EXPIRED/i);

    // 6. Reused SubmissionSession with different digest rejected with 409
    const reusedPrisma = makePrisma({
      submissionSession: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'ss-used',
          status: SubmissionSessionStatus.CONSUMED,
          expiresAt: new Date(Date.now() + 60_000),
          requestDigestSha256: 'f'.repeat(64),
          cachedResponseJson: '{"success":true}',
        }),
      },
    });
    await expect(new ReportsService(reusedPrisma, new CvssService(), auditStub).submitReport(baseDto)).rejects.toThrow(ConflictException);

    // 7. Stale recipientSetVersion rejected with 409
    await expect(svc.submitReport({ ...baseDto, recipientSetVersion: 1 })).rejects.toThrow(/STALE_RECIPIENT_SET_VERSION/i);

    // 8. Missing recovery key recipient in PKESK rejected
    const guestOnlyMsg = String(
      await openpgp.encrypt({
        message: await openpgp.createMessage({ text: 'missing recovery key' }),
        encryptionKeys: await openpgp.readKey({ armoredKey: guestPub }),
        format: 'armored',
        config: { v6Keys: true, aeadProtect: true },
      }),
    );
    const guestOnlySha = parseOpenPgpV6EncryptedMessage(guestOnlyMsg).seipdv2BodySha256;
    await expect(
      svc.submitReport({ ...baseDto, encryptedPayload: guestOnlyMsg, payloadBodySha256: guestOnlySha }),
    ).rejects.toThrow(/Master Recovery Key/i);

    // 9. Happy path Guest submission: encryptedGuestCredentialsArmored decryptable by guest, zero plaintext token in cache
    const happyPrisma = makePrisma();
    const auditSpy: any = { appendEvent: vi.fn().mockResolvedValue({}) };
    const happySvc = new ReportsService(happyPrisma, new CvssService(), auditSpy);
    const res = await happySvc.submitReport(baseDto);

    expect(res.success).toBe(true);
    expect(res.guestActorId).toBeTruthy();
    expect(res.encryptedGuestCredentialsArmored).toContain('-----BEGIN PGP MESSAGE-----');

    // Decrypt encryptedGuestCredentialsArmored using guest's ephemeral private key
    const privKey = await openpgp.readPrivateKey({ armoredKey: guestPriv });
    const decrypted = await openpgp.decrypt({
      message: await openpgp.readMessage({ armoredMessage: res.encryptedGuestCredentialsArmored }),
      decryptionKeys: privKey,
      format: 'utf8',
    });
    const creds = JSON.parse(String(decrypted.data));
    expect(creds.report_id).toBe(res.report.id);
    expect(creds.guest_actor_id).toBe(res.guestActorId);
    expect(creds.access_token).toMatch(/^[0-9a-f]{64}$/);

    // Verify raw access_token is NEVER stored in DB report row or submission_sessions.cachedResponseJson (FR-1.6b)
    const createReportArg = happyPrisma.report.create.mock.calls[0][0].data;
    expect(createReportArg.guestTokenHash).toBe(createHash('sha256').update(creds.access_token).digest('hex'));
    const sessionUpdateArg = happyPrisma.submissionSession.updateMany.mock.calls[0][0].data;
    expect(sessionUpdateArg.cachedResponseJson).not.toContain(creds.access_token);
    expect(auditSpy.appendEvent).toHaveBeenCalledTimes(1);
    // Audit #98: REPORT_SUBMITTED must receive the active transaction client `tx` (atomic with report + session)
    expect(auditSpy.appendEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'REPORT_SUBMITTED', reportId: res.report.id }),
      happyPrisma,
    );

    // If audit append fails inside the transaction, submitReport fails closed (rolls back tx in Postgres)
    const failingAuditSpy: any = { appendEvent: vi.fn().mockRejectedValue(new Error('audit head lock failed')) };
    const failAuditSvc = new ReportsService(makePrisma(), new CvssService(), failingAuditSpy);
    await expect(failAuditSvc.submitReport(baseDto)).rejects.toThrow('audit head lock failed');
  });

  it('persists validated RFC 9580 v6 recoveryPublicKey during AuthService.completeOnboarding (FR-3.6)', async () => {
    const prisma: any = {
      userMembership: {
        findUnique: vi.fn().mockResolvedValue({
          role: 'ORG_OWNER',
          status: 'ACTIVE',
          user: { mfaEnabled: true, totpSecretCipher: null },
        }),
      },
      program: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      organization: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn().mockResolvedValue({
          id: ORG_ID,
          name: 'Acme',
          slug: 'acme',
          domain: 'acme.com',
          domainVerified: true,
          onboardingCompletedAt: new Date(),
        }),
      },
    };
    prisma.withTenantContext = vi.fn(async (_orgId: string, fn: any) => fn(prisma));
    const auth = new AuthService(prisma);
    vi.spyOn(auth as any, 'hasValidStoredTotpSecret').mockReturnValue(true);

    // Mock/invalid recovery key rejected
    await expect(
      auth.completeOnboarding(MEMBER_ID, {
        organizationId: ORG_ID,
        recoveryPublicKey: '-----BEGIN BBT MASTER RECOVERY KEY BLOCK-----\nfake\n-----END BBT MASTER RECOVERY KEY BLOCK-----',
      }),
    ).rejects.toThrow(BadRequestException);

    // Valid RFC 9580 v6 recovery key persisted on program(s) inside withTenantContext
    const res = await auth.completeOnboarding(MEMBER_ID, {
      organizationId: ORG_ID,
      recoveryPublicKey: recoveryPub,
    });
    expect(res.success).toBe(true);
    expect(prisma.withTenantContext).toHaveBeenCalledWith(ORG_ID, expect.any(Function));
    expect(prisma.program.updateMany).toHaveBeenCalledWith({
      where: { organizationId: ORG_ID },
      data: { recoveryPublicKey: recoveryPub.trim() },
    });
  });
});
