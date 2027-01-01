import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as openpgp from 'openpgp';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { MembershipRole, OperationalLabel, RejectionCode, ReportState } from '@prisma/client';
import { StepUpMfaGuard, STEP_UP_MFA_WINDOW_MS } from './auth/guards/step-up-mfa.guard.js';
import { AuthService } from './auth/auth.service.js';
import { encryptTotpSecret } from './auth/totp-encryption.js';
import { generateTotpCode } from './auth/totp.util.js';
import { ALLOWED_REPORT_TRANSITIONS, validateReportTransition } from './reports/report-fsm.js';
import { ReportsService } from './reports/reports.service.js';
import { CvssService } from './cvss/cvss.service.js';
import { KeysService, computeOpenPgpV6FingerprintFromArmor } from './keys/keys.service.js';
import { encryptGithubPat, decryptGithubPat } from './crypto/secret-envelope.util.js';
import { TenantScopeGuard } from './tenant-scope.guard.js';
import { Reflector } from '@nestjs/core';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const REPORT_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const HUNTER_ID = '44444444-4444-4444-8444-444444444444';
const TOTP_KEY = Buffer.alloc(32, 5).toString('base64');


/** A real OpenPGP v6 PKESK + SEIPDv2 message: encrypted transition fields reject plaintext. */
async function encryptV6Fixture(text: string): Promise<string> {
  const { publicKey } = await openpgp.generateKey({
    type: 'curve25519',
    userIDs: [{ name: 'Fixture' }],
    format: 'object',
    config: { v6Keys: true, aeadProtect: true },
  });
  return String(
    await openpgp.encrypt({ message: await openpgp.createMessage({ text }), encryptionKeys: publicKey, config: { v6Keys: true, aeadProtect: true } }),
  );
}

describe('Phase C — Step-Up MFA, 15-State FSM, CVSS History, USER_KEY & REPORT_RECIPIENT Isolation', () => {
  const prevKey = process.env.TOTP_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.TOTP_ENCRYPTION_KEY = TOTP_KEY;
  });

  afterEach(() => {
    if (prevKey === undefined) delete process.env.TOTP_ENCRYPTION_KEY;
    else process.env.TOTP_ENCRYPTION_KEY = prevKey;
  });

  describe('1. 10-Minute Step-Up MFA Guard & Endpoint (FR-1.3c)', () => {
    it('allows fresh mfaVerifiedAt within 10 minutes and rejects missing/expired with MFA_STEP_UP_REQUIRED', () => {
      const guard = new StepUpMfaGuard();
      const ctx = (mfaVerifiedAt: any) =>
        ({ switchToHttp: () => ({ getRequest: () => ({ session: { mfaVerifiedAt } }) }) }) as any;

      expect(guard.canActivate(ctx(new Date()))).toBe(true);
      expect(() => guard.canActivate(ctx(null))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(ctx(new Date(Date.now() - STEP_UP_MFA_WINDOW_MS - 1000)))).toThrow(
        ForbiddenException,
      );
    });

    it('verifies TOTP, advances lastTotpCounter monotonically, updates session.mfaVerifiedAt, and blocks replay', async () => {
      const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
      const cipher = encryptTotpSecret(secret);
      const code = generateTotpCode(secret);
      const prisma = {
        user: {
          findUnique: vi.fn().mockResolvedValue({ mfaEnabled: true, totpSecretCipher: cipher }),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        session: { update: vi.fn().mockResolvedValue({}) },
        $queryRawUnsafe: vi.fn().mockResolvedValue([{ attempt_count: 1, retry_after_seconds: 900 }]),
        $executeRawUnsafe: vi.fn().mockResolvedValue(1),
      } as any;
      const auth = new AuthService(prisma);

      const ok = await auth.verifyStepUpMfa(USER_ID, 'sess-1', code);
      expect(ok.verified).toBe(true);
      expect(prisma.session.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'sess-1' }, data: { mfaVerifiedAt: expect.any(Date) } }),
      );

      // Replay (updateMany returns count: 0) -> 401
      prisma.user.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(auth.verifyStepUpMfa(USER_ID, 'sess-1', code)).rejects.toThrow(UnauthorizedException);

      // Non-MFA user -> 403
      prisma.user.findUnique.mockResolvedValueOnce({ mfaEnabled: false, totpSecretCipher: null });
      await expect(auth.verifyStepUpMfa(USER_ID, 'sess-1', code)).rejects.toThrow(ForbiddenException);

      // Past the limit even the right code is refused, before it is looked at -> 429
      prisma.$queryRawUnsafe.mockResolvedValueOnce([{ attempt_count: 6, retry_after_seconds: 600 }]);
      prisma.user.updateMany.mockClear();
      await expect(auth.verifyStepUpMfa(USER_ID, 'sess-1', code)).rejects.toMatchObject({ status: 429 });
      expect(prisma.user.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('2. Deterministic 15-State Lifecycle FSM & Authority Rules (FR-7.1–FR-7.6)', () => {
    it('defines all 15 ReportState entries and enforces WITHDRAWN as permanently non-reopenable', () => {
      const allStates = Object.values(ReportState);
      expect(allStates).toHaveLength(15);
      for (const s of allStates) {
        expect(ALLOWED_REPORT_TRANSITIONS[s]).toBeDefined();
      }
      expect(ALLOWED_REPORT_TRANSITIONS[ReportState.WITHDRAWN]).toEqual([]);
      expect(() =>
        validateReportTransition({
          reportId: REPORT_ID,
          fromState: ReportState.WITHDRAWN,
          toState: ReportState.TRIAGING,
          actorUserId: USER_ID,
          actorRole: MembershipRole.ORG_OWNER,
          auditJustificationCiphertext: 'cipher',
        }),
      ).toThrow(/permanently terminal/i);
    });

    it('enforces ORG_OWNER + 10-min step-up MFA on RISK_ACCEPTED and REJECTED_SPAM recovery', () => {
      // Non-owner blocked on RISK_ACCEPTED
      expect(() =>
        validateReportTransition({
          reportId: REPORT_ID,
          fromState: ReportState.TRIAGING,
          toState: ReportState.RISK_ACCEPTED,
          actorUserId: USER_ID,
          actorRole: MembershipRole.ORG_ADMIN,
          mfaVerifiedAt: new Date(),
          riskRationaleCiphertext: 'cipher',
          riskReviewDate: '2027-01-01T00:00:00.000Z',
        }),
      ).toThrow(ForbiddenException);

      // ORG_OWNER without fresh MFA blocked
      expect(() =>
        validateReportTransition({
          reportId: REPORT_ID,
          fromState: ReportState.TRIAGING,
          toState: ReportState.RISK_ACCEPTED,
          actorUserId: USER_ID,
          actorRole: MembershipRole.ORG_OWNER,
          mfaVerifiedAt: null,
          riskRationaleCiphertext: 'cipher',
          riskReviewDate: '2027-01-01T00:00:00.000Z',
        }),
      ).toThrow(ForbiddenException);

      // ORG_OWNER with fresh MFA + fields succeeds
      expect(
        validateReportTransition({
          reportId: REPORT_ID,
          fromState: ReportState.TRIAGING,
          toState: ReportState.RISK_ACCEPTED,
          actorUserId: USER_ID,
          actorRole: MembershipRole.ORG_OWNER,
          mfaVerifiedAt: new Date(),
          riskRationaleCiphertext: 'cipher',
          riskReviewDate: '2027-01-01T00:00:00.000Z',
        }),
      ).toEqual({ action: 'RISK_ACCEPTED' });

      // REJECTED_SPAM -> TRIAGING requires ORG_OWNER + fresh MFA + justification
      expect(
        validateReportTransition({
          reportId: REPORT_ID,
          fromState: ReportState.REJECTED_SPAM,
          toState: ReportState.TRIAGING,
          actorUserId: USER_ID,
          actorRole: MembershipRole.ORG_OWNER,
          mfaVerifiedAt: new Date(),
          auditJustificationCiphertext: 'false-positive-cipher',
        }),
      ).toEqual({ action: 'REOPEN_SPAM_RECOVERY' });
    });

    it('enforces capacity_deadline_paused and 14-day timer on CLOSED_UNVERIFIED_TIMEOUT & VERIFIED_INTERNAL CoI', () => {
      const past = new Date(Date.now() - 60_000);
      expect(() =>
        validateReportTransition({
          reportId: REPORT_ID,
          fromState: ReportState.RETEST_PENDING,
          toState: ReportState.CLOSED_UNVERIFIED_TIMEOUT,
          actorUserId: USER_ID,
          retestTimeoutDue: past,
          capacityDeadlinePaused: true,
          auditJustificationCiphertext: 'cipher',
        }),
      ).toThrow(BadRequestException);

      expect(
        validateReportTransition({
          reportId: REPORT_ID,
          fromState: ReportState.RETEST_PENDING,
          toState: ReportState.VERIFIED_INTERNAL,
          actorUserId: USER_ID,
          verificationNotesCiphertext: 'notes-cipher',
          verifierAuthoredFix: false,
        }),
      ).toEqual({ action: 'VERIFIED_INTERNAL' });
    });

    it('starts the FR-5.4 fix clock on first acceptance only', async () => {
      const auditSpy = { appendEvent: vi.fn().mockResolvedValue({}) } as any;
      const base = {
        id: REPORT_ID,
        organizationId: ORG_ID,
        state: ReportState.TRIAGING,
        stateVersion: 2,
        operationalLabel: OperationalLabel.INJECTION_VULNERABILITY,
        assetScope: 'api.acme.com',
        cvssVector: null,
        cvssScore: '9.8',
        cvssSuggested: null,
        hunterId: HUNTER_ID,
        capacityDeadlinePaused: false,
        slaRemediationDue: null as Date | null,
        recipients: [{ userId: USER_ID, recipientLane: 'CLASS_C' }],
      };
      const prisma: any = {
        report: { findFirst: vi.fn(), updateMany: vi.fn().mockResolvedValue({ count: 1 }), update: vi.fn() },
      };
      prisma.withTenantContext = vi.fn(async (_orgId: string, fn: any) => fn(prisma));
      prisma.$executeRaw ??= vi.fn().mockResolvedValue(1); // FR-8.4 Priority-0 marker
      prisma.user ??= { findUnique: vi.fn().mockResolvedValue({ email: 'hunter@research.test' }) }; // FR-5.3 outbox recipient
      prisma.notificationOutbox ??= { create: vi.fn().mockResolvedValue({ id: 'ob-1' }) };
      const svc = new ReportsService(prisma, new CvssService(), auditSpy);
      const accept = () =>
        svc.transitionReportState(REPORT_ID, ORG_ID, 'acme', { userId: USER_ID, role: MembershipRole.ORG_DEFENDER }, {
          targetState: ReportState.ACCEPTED,
          expectedStateVersion: 2,
        });

      prisma.report.findFirst.mockResolvedValueOnce(base);
      const before = Date.now();
      await accept();
      const due = prisma.report.updateMany.mock.calls[0][0].data.slaRemediationDue as Date;
      expect(due.getTime() - before).toBeGreaterThanOrEqual(14 * 24 * 3_600_000 - 1_000);
      expect(due.getTime() - before).toBeLessThanOrEqual(14 * 24 * 3_600_000 + 5_000);

      prisma.report.findFirst.mockResolvedValueOnce({ ...base, slaRemediationDue: new Date('2026-01-01T00:00:00Z') });
      await accept();
      expect(prisma.report.updateMany.mock.calls[1][0].data).not.toHaveProperty('slaRemediationDue');
    });

    it('transitions report atomically with stateVersion 409 conflict detection, RLS, and audit logging', async () => {
      const auditSpy = { appendEvent: vi.fn().mockResolvedValue({}) } as any;
      const reportRow = {
        id: REPORT_ID,
        organizationId: ORG_ID,
        state: ReportState.TRIAGING,
        stateVersion: 2,
        operationalLabel: OperationalLabel.INJECTION_VULNERABILITY,
        assetScope: 'api.acme.com',
        cvssVector: null,
        cvssScore: null,
        hunterId: HUNTER_ID,
        capacityDeadlinePaused: false,
        recipients: [{ userId: USER_ID, recipientLane: 'CLASS_C' }],
      };
      const prisma: any = {
        report: {
          findFirst: vi.fn().mockResolvedValue(reportRow),
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          update: vi.fn().mockResolvedValue({}),
        },
        cvssAssessmentHistory: {
          create: vi.fn().mockResolvedValue({ id: 'hist-1' }),
        },
      };
      prisma.withTenantContext = vi.fn(async (_orgId: string, fn: any) => fn(prisma));
      prisma.$executeRaw ??= vi.fn().mockResolvedValue(1); // FR-8.4 Priority-0 marker
      prisma.user ??= { findUnique: vi.fn().mockResolvedValue({ email: 'hunter@research.test' }) }; // FR-5.3 outbox recipient
      prisma.notificationOutbox ??= { create: vi.fn().mockResolvedValue({ id: 'ob-1' }) };
      const svc = new ReportsService(prisma, new CvssService(), auditSpy);

      // Non-recipient defender is blocked with 403 (Audit #91 Critical fix)
      prisma.report.findFirst.mockResolvedValueOnce({ ...reportRow, recipients: [] });
      await expect(
        svc.transitionReportState(
          REPORT_ID,
          ORG_ID,
          'acme',
          { userId: USER_ID, role: MembershipRole.ORG_DEFENDER },
          { targetState: ReportState.NEED_MORE_INFO, expectedStateVersion: 2 },
        ),
      ).rejects.toThrow(ForbiddenException);

      // Stale stateVersion -> 409
      await expect(
        svc.transitionReportState(
          REPORT_ID,
          ORG_ID,
          'acme',
          { userId: USER_ID, role: MembershipRole.ORG_DEFENDER },
          { targetState: ReportState.NEED_MORE_INFO, expectedStateVersion: 1 },
        ),
      ).rejects.toThrow(ConflictException);

      // Valid TRIAGING -> REJECTED_INVALID increments stateVersion & appends AuditEvent
      const res = await svc.transitionReportState(
        REPORT_ID,
        ORG_ID,
        'acme',
        { userId: USER_ID, role: MembershipRole.ORG_DEFENDER },
        {
          targetState: ReportState.REJECTED_INVALID,
          expectedStateVersion: 2,
          rejectionCode: RejectionCode.OUT_OF_SCOPE,
          rejectionReasonCiphertext: await encryptV6Fixture('Out of scope: staging host is not listed.'),
        },
      );
      expect(res.toState).toBe(ReportState.REJECTED_INVALID);
      expect(res.stateVersion).toBe(3);
      expect(prisma.withTenantContext).toHaveBeenCalledWith(ORG_ID, expect.any(Function));
      expect(auditSpy.appendEvent).toHaveBeenCalledTimes(1);

      // FR-4.4: assessCvss recalculates score, creates history, and logs CVSS_ASSESSED
      const cvssRes = await svc.assessCvss(
        REPORT_ID,
        ORG_ID,
        'acme',
        USER_ID,
        {
          vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
          explanationCiphertext: 'class-b-explanation',
          internalNotesCiphertext: 'class-c-notes',
          seipdv2BodySha256: 'a'.repeat(64),
        },
        MembershipRole.ORG_DEFENDER,
      );
      expect(cvssRes.baseScore).toBe(9.8);
      expect(prisma.cvssAssessmentHistory.create).toHaveBeenCalledTimes(1);
      expect(auditSpy.appendEvent).toHaveBeenCalledTimes(2);
    });
  });

  describe('3. USER_KEY, /pgp-key.asc & REPORT_RECIPIENT Class C Stripping (FR-1.2b, FR-2.3, FR-3.1)', () => {
    // Construct a minimal syntactically valid RFC 9580 v6 OpenPGP Public-Key Packet (Tag 6, new format 0xC6)
    const v6Body = Buffer.concat([Buffer.from([0x06, 0x67, 0x00, 0x00, 0x01, 0x1b, 0x00, 0x00, 0x00, 0x20]), Buffer.alloc(32, 0x42)]);
    const v6Packet = Buffer.concat([Buffer.from([0xc6, v6Body.length]), v6Body]);
    const sampleArmor = `-----BEGIN PGP PUBLIC KEY BLOCK-----\n\n${v6Packet.toString('base64')}\n-----END PGP PUBLIC KEY BLOCK-----`;
    const validFingerprint = computeOpenPgpV6FingerprintFromArmor(sampleArmor);

    it('verifies RFC 9580 v6 fingerprint from armor, blocks spoofed fingerprints, requires recovery key on /pgp-key.asc, and tests Audit #85 fixes', async () => {
      const prisma: any = {
        userKey: {
          findUnique: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'k-existing' }),
          create: vi.fn().mockResolvedValue({ id: 'k-1', fingerprint: validFingerprint, isActive: true }),
          findFirst: vi.fn().mockResolvedValue({ id: 'k-1', isActive: true }),
          update: vi.fn().mockResolvedValue({}),
        },
        program: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'p-1',
            slug: 'acme',
            recipientSetVersion: 3,
            recoveryPublicKey: sampleArmor,
            defenders: [{ user: { keys: [{ publicKeyArmor: sampleArmor, fingerprint: validFingerprint }] } }],
          }),
        },
      };
      const keys = new KeysService(prisma);

      // Spoofed fingerprint rejected (Audit #91)
      await expect(
        keys.registerUserKey(USER_ID, { publicKeyArmor: sampleArmor, fingerprint: '0'.repeat(64) }),
      ).rejects.toThrow(BadRequestException);

      // Invalid RFC 9580 v6 packet structure (unsupported algorithm ID 99 & bad keyMaterialLen) rejected (Audit #92)
      const badAlgBody = Buffer.concat([Buffer.from([0x06, 0x67, 0x00, 0x00, 0x01, 99, 0x00, 0x00, 0x00, 0x20]), Buffer.alloc(32, 0x42)]);
      const badAlgPacket = Buffer.concat([Buffer.from([0xc6, badAlgBody.length]), badAlgBody]);
      const badAlgArmor = `-----BEGIN PGP PUBLIC KEY BLOCK-----\n\n${badAlgPacket.toString('base64')}\n-----END PGP PUBLIC KEY BLOCK-----`;
      expect(() => computeOpenPgpV6FingerprintFromArmor(badAlgArmor)).toThrow(/Unsupported OpenPGP v6 public key algorithm/i);

      const badLenBody = Buffer.concat([Buffer.from([0x06, 0x67, 0x00, 0x00, 0x01, 27, 0x00, 0x00, 0x00, 0x25]), Buffer.alloc(32, 0x42)]);
      const badLenPacket = Buffer.concat([Buffer.from([0xc6, badLenBody.length]), badLenBody]);
      const badLenArmor = `-----BEGIN PGP PUBLIC KEY BLOCK-----\n\n${badLenPacket.toString('base64')}\n-----END PGP PUBLIC KEY BLOCK-----`;
      expect(() => computeOpenPgpV6FingerprintFromArmor(badLenArmor)).toThrow(/material length/i);

      // Ed25519 (alg 27) with 33 bytes of key material (not exact 32 octets) rejected (Audit #93)
      const overEdBody = Buffer.concat([Buffer.from([0x06, 0x67, 0x00, 0x00, 0x01, 27, 0x00, 0x00, 0x00, 33]), Buffer.alloc(33, 0x42)]);
      const overEdPacket = Buffer.concat([Buffer.from([0xc6, overEdBody.length]), overEdBody]);
      const overEdArmor = `-----BEGIN PGP PUBLIC KEY BLOCK-----\n\n${overEdPacket.toString('base64')}\n-----END PGP PUBLIC KEY BLOCK-----`;
      expect(() => computeOpenPgpV6FingerprintFromArmor(overEdArmor)).toThrow(/exactly 32 octets/i);

      // Audit #94: Legacy EdDSA (22) & ECDH (18) RFC 9580 §5.5.5 OID, point encoding, and KDF validation
      const wrapV6 = (alg: number, mat: Buffer) => {
        const hdr = Buffer.alloc(10);
        hdr[0] = 6;
        hdr.writeUInt32BE(0x67000001, 1);
        hdr[5] = alg;
        hdr.writeUInt32BE(mat.length, 6);
        const body = Buffer.concat([hdr, mat]);
        const pkt = Buffer.concat([Buffer.from([0xc6, body.length]), body]);
        return `-----BEGIN PGP PUBLIC KEY BLOCK-----\n\n${pkt.toString('base64')}\n-----END PGP PUBLIC KEY BLOCK-----`;
      };
      // Valid legacy EdDSA (Ed25519 OID + 0x40 prefix + 32-byte point, 263 bits)
      const edOid = Buffer.from('2b06010401da470f01', 'hex');
      const validEd22Mat = Buffer.concat([Buffer.from([edOid.length]), edOid, Buffer.from([0x01, 0x07, 0x40]), Buffer.alloc(32, 0x11)]);
      expect(computeOpenPgpV6FingerprintFromArmor(wrapV6(22, validEd22Mat))).toMatch(/^[0-9a-f]{64}$/);
      // Unsupported OID rejected for legacy EdDSA
      const badEdOidMat = Buffer.concat([Buffer.from([9]), Buffer.alloc(9, 0xaa), Buffer.from([0x01, 0x07, 0x40]), Buffer.alloc(32, 0x11)]);
      expect(() => computeOpenPgpV6FingerprintFromArmor(wrapV6(22, badEdOidMat))).toThrow(/Unsupported legacy EdDSA curve OID/i);
      // Bad point prefix (0x02 instead of 0x40) rejected for legacy EdDSA
      const badEdPrefixMat = Buffer.concat([Buffer.from([edOid.length]), edOid, Buffer.from([0x01, 0x07, 0x02]), Buffer.alloc(32, 0x11)]);
      expect(() => computeOpenPgpV6FingerprintFromArmor(wrapV6(22, badEdPrefixMat))).toThrow(/0x40 prefix/i);
      // Valid ECDH Curve25519 (OID + 0x40 + 32-byte point + KDF 03 01 08 07)
      const c25519Oid = Buffer.from('2b060104019755010501', 'hex');
      const validEcdhMat = Buffer.concat([Buffer.from([c25519Oid.length]), c25519Oid, Buffer.from([0x01, 0x07, 0x40]), Buffer.alloc(32, 0x22), Buffer.from([0x03, 0x01, 0x08, 0x07])]);
      expect(computeOpenPgpV6FingerprintFromArmor(wrapV6(18, validEcdhMat))).toMatch(/^[0-9a-f]{64}$/);
      // Invalid KDF hash alg (0xff) rejected for ECDH
      const badKdfMat = Buffer.concat([Buffer.from([c25519Oid.length]), c25519Oid, Buffer.from([0x01, 0x07, 0x40]), Buffer.alloc(32, 0x22), Buffer.from([0x03, 0x01, 0xff, 0x07])]);
      expect(() => computeOpenPgpV6FingerprintFromArmor(wrapV6(18, badKdfMat))).toThrow(/KDF parameters/i);

      // Matching RFC 9580 v6 fingerprint accepted
      const created = await keys.registerUserKey(USER_ID, {
        publicKeyArmor: sampleArmor,
        fingerprint: validFingerprint.toUpperCase(),
      });
      expect(created.id).toBe('k-1');

      await expect(
        keys.registerUserKey(USER_ID, { publicKeyArmor: sampleArmor, fingerprint: validFingerprint }),
      ).rejects.toThrow(ConflictException);

      // Key revocation (FR-3.8a 3) is covered in keys/key-revocation.spec.ts.

      const keyring = await keys.getProgramPublicKeyringArmor('acme');
      expect(keyring).toContain('# BugBountyTracker Program Keyring: acme (recipient_set_version=3)');
      expect(keyring).toContain('-----BEGIN PGP PUBLIC KEY BLOCK-----');

      // Missing recovery key rejected even if defender keys exist (Audit #91)
      prisma.program.findFirst.mockResolvedValueOnce({
        id: 'p-1',
        slug: 'acme',
        recipientSetVersion: 3,
        recoveryPublicKey: 'PENDING_BROWSER_KEY_GENERATION',
        defenders: [{ user: { keys: [{ publicKeyArmor: sampleArmor, fingerprint: validFingerprint }] } }],
      });
      await expect(keys.getProgramPublicKeyringArmor('acme')).rejects.toThrow(NotFoundException);

      // Audit #85 F1: AES-256-GCM GitHub PAT round-trip
      const encryptedPat = encryptGithubPat('ghp_secret_private_repo_token');
      expect(encryptedPat.startsWith('v1.')).toBe(true);
      expect(decryptGithubPat(encryptedPat)).toBe('ghp_secret_private_repo_token');

      // Audit #85 F5: TenantScopeGuard rejects conflicting x-program-id vs body.programId
      const guard = new TenantScopeGuard({} as any, { getAllAndOverride: () => false } as unknown as Reflector);
      await expect(
        guard.canActivate({
          getHandler: () => (() => {}),
          getClass: () => class {},
          switchToHttp: () => ({
            getRequest: () => ({
              method: 'POST',
              baseUrl: '/api',
              route: { path: '/v1/reports' },
              headers: { 'x-organization-id': ORG_ID, 'x-program-id': 'prog-a' },
              body: { programId: 'prog-b' },
              query: {},
              params: {},
              user: { id: USER_ID, memberships: [{ organizationId: ORG_ID, status: 'ACTIVE', role: 'ORG_OWNER' }] },
            }),
          }),
        } as any),
      ).rejects.toThrow(/Conflicting program scope/i);
    });

    it('enforces REPORT_RECIPIENT and strips Class C fields for hunters and ORG_READONLY', async () => {
      const fullReport = {
        id: REPORT_ID,
        organizationId: ORG_ID,
        programId: 'p-1',
        hunterId: HUNTER_ID,
        state: ReportState.TRIAGING,
        stateVersion: 1,
        operationalLabel: OperationalLabel.AUTHENTICATION_BYPASS,
        assetScope: 'auth.acme.com',
        cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
        cvssScore: 9.8,
        titleCiphertext: 'CLASS_B_TITLE',
        encryptedPayload: 'CLASS_B_BODY',
        riskRationaleCiphertext: 'CLASS_C_RATIONALE',
        recipients: [],
        messages: [
          { id: 'm1', lane: 'RESEARCHER_ORG', senderActorType: 'HUNTER', encryptedBody: 'CLASS_B_MSG', createdAt: new Date() },
          { id: 'm2', lane: 'REVIEWER_INTERNAL', senderActorType: 'DEFENDER', encryptedBody: 'CLASS_C_MSG', createdAt: new Date() },
        ],
        cvssHistory: [
          { id: 'h1', newVector: 'v', newScore: 9.8, explanationCiphertext: 'CLASS_B_EXP', internalNotesCiphertext: 'CLASS_C_NOTE', createdAt: new Date() },
        ],
      };

      const prisma: any = {
        report: { findFirst: vi.fn().mockResolvedValue(fullReport) },
      };
      prisma.withTenantContext = vi.fn(async (_orgId: string, fn: any) => fn(prisma));
      prisma.$executeRaw ??= vi.fn().mockResolvedValue(1); // FR-8.4 Priority-0 marker
      prisma.user ??= { findUnique: vi.fn().mockResolvedValue({ email: 'hunter@research.test' }) }; // FR-5.3 outbox recipient
      prisma.notificationOutbox ??= { create: vi.fn().mockResolvedValue({ id: 'ob-1' }) };
      const keys = new KeysService(prisma);

      // 1. Unassigned defender not in REPORT_RECIPIENT -> 403
      await expect(
        keys.getRecipientScopedReport(REPORT_ID, ORG_ID, USER_ID, MembershipRole.ORG_DEFENDER),
      ).rejects.toThrow(ForbiddenException);

      // 2. ORG_READONLY -> Class A only (zero Class B or Class C)
      const ro = await keys.getRecipientScopedReport(REPORT_ID, ORG_ID, USER_ID, MembershipRole.ORG_READONLY);
      expect(ro.titleCiphertext).toBeNull();
      expect(ro.riskRationaleCiphertext).toBeNull();
      expect(ro.messages).toEqual([]);
      expect(ro.cvssHistory[0].internalNotesCiphertext).toBeNull();

      // 3. Submitting hunter -> Class B allowed, Class C strictly stripped
      const hunterView = await keys.getRecipientScopedReport(REPORT_ID, ORG_ID, HUNTER_ID, undefined);
      expect(hunterView.titleCiphertext).toBe('CLASS_B_TITLE');
      expect(hunterView.riskRationaleCiphertext).toBeNull();
      expect(hunterView.messages).toHaveLength(1);
      expect(hunterView.messages[0].lane).toBe('RESEARCHER_ORG');
      expect(hunterView.cvssHistory[0].explanationCiphertext).toBe('CLASS_B_EXP');
      expect(hunterView.cvssHistory[0].internalNotesCiphertext).toBeNull();

      // 4. ORG_OWNER -> both Class B and Class C visible
      const ownerView = await keys.getRecipientScopedReport(REPORT_ID, ORG_ID, USER_ID, MembershipRole.ORG_OWNER);
      expect(ownerView.riskRationaleCiphertext).toBe('CLASS_C_RATIONALE');
      expect(ownerView.messages).toHaveLength(2);
      expect(ownerView.cvssHistory[0].internalNotesCiphertext).toBe('CLASS_C_NOTE');
    });

    it('uses narrow app.definer_public_slug RLS policy (not app.definer_cron_mode=ON) in public keyring migration (Audit #93)', async () => {
      const { readFileSync } = await import('node:fs');
      const { resolve } = await import('node:path');
      const sql = readFileSync(
        resolve(process.cwd(), 'prisma/migrations/20261220030000_phase_c_public_keyring_definer/migration.sql'),
        'utf8',
      );
      expect(sql).toContain('rls_programs_public_keyring_definer');
      expect(sql).toContain('app.definer_public_slug');
      expect(sql).not.toContain("'app.definer_cron_mode', 'ON'");
    });
  });
});
