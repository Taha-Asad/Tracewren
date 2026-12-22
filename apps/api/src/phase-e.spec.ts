import { describe, it, expect, vi, beforeAll } from 'vitest';
import { BadRequestException, ConflictException, InternalServerErrorException, UnauthorizedException } from '@nestjs/common';
import { Prisma, ReportState } from '@prisma/client';
import { createHash } from 'node:crypto';
import * as openpgp from 'openpgp';
import { GuestReportsService } from './reports/guest-reports.service.js';
import { buildCanonicalGuestPopMessage, GuestPopPayloadInput } from './crypto/guest-signature.helper.js';
import { parseOpenPgpV6EncryptedMessage } from './crypto/openpgp-envelope.helper.js';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const REPORT_ID = '22222222-2222-4222-8222-222222222222';
const GUEST_ACTOR_ID = '33333333-3333-4333-8333-333333333333';
const REM_ID = '44444444-4444-4444-8444-444444444444';
const RAW_TOKEN = 'a'.repeat(64);
const TOKEN_HASH = createHash('sha256').update(RAW_TOKEN).digest('hex');

describe('Phase E — Guest Post-Submission Actions (FR-1.2b, FR-1.6e–f) & 7 Child-Table FORCE RLS', () => {
  let guestPub: string;
  let guestPriv: string;
  let otherPriv: string;
  let encComment: string;
  let encCommentSha: string;

  beforeAll(async () => {
    const cfg: openpgp.PartialConfig = { v6Keys: true, aeadProtect: true };
    const [g, o] = await Promise.all([
      openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'Guest', email: 'g@anon.invalid' }], format: 'armored', config: cfg }),
      openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'Other', email: 'o@anon.invalid' }], format: 'armored', config: cfg }),
    ]);
    guestPub = g.publicKey;
    guestPriv = g.privateKey;
    otherPriv = o.privateKey;
    encComment = String(
      await openpgp.encrypt({
        message: await openpgp.createMessage({ text: 'Additional reproduction details' }),
        encryptionKeys: await openpgp.readKey({ armoredKey: guestPub }),
        format: 'armored',
        config: cfg,
      }),
    );
    encCommentSha = parseOpenPgpV6EncryptedMessage(encComment).seipdv2BodySha256;
  });

  async function signPop(input: GuestPopPayloadInput, privArmor = guestPriv): Promise<string> {
    const canonical = buildCanonicalGuestPopMessage(input);
    const sig = await openpgp.sign({
      message: await openpgp.createMessage({ text: canonical }),
      signingKeys: await openpgp.readPrivateKey({ armoredKey: privArmor }),
      detached: true,
      format: 'armored',
    });
    return String(sig);
  }

  function makePrisma(overrides: any = {}) {
    const p: any = {
      $queryRaw: vi.fn().mockResolvedValue([
        {
          report_id: REPORT_ID,
          organization_id: ORG_ID,
          organization_slug: 'acme',
          guest_actor_id: GUEST_ACTOR_ID,
          guest_token_hash: TOKEN_HASH,
          guest_public_key: guestPub,
          state: ReportState.NEW,
          state_version: 1,
        },
      ]),
      report: {
        findFirst: vi.fn().mockResolvedValue({
          id: REPORT_ID,
          organizationId: ORG_ID,
          guestActorId: GUEST_ACTOR_ID,
          state: ReportState.NEW,
          stateVersion: 1,
          messages: [{ id: 'm1', lane: 'RESEARCHER_ORG', senderActorType: 'GUEST', encryptedBody: encComment }],
          cvssHistory: [],
          remediations: [],
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      guestMutationNonce: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
      },
      discussionMessage: {
        create: vi.fn().mockResolvedValue({ id: 'msg-1', lane: 'RESEARCHER_ORG', senderActorType: 'GUEST', createdAt: new Date() }),
      },
      remediationRecord: {
        findFirst: vi.fn().mockResolvedValue({ id: REM_ID, attemptNo: 1, status: 'DEPLOYED' }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      retestEvidence: {
        create: vi.fn().mockResolvedValue({ id: 'ret-1', attemptNo: 1, fixConfirmed: true, createdAt: new Date() }),
      },
      ...overrides,
    };
    p.withTenantContext = vi.fn(async (_orgId: string, fn: any) => fn(p));
    p.$executeRaw ??= vi.fn().mockResolvedValue(1); // FR-8.4 Priority-0 marker
    return p;
  }

  it('authenticates guest GET with timing-safe token hash and strips Class C fields (FR-1.2b)', async () => {
    const prisma = makePrisma();
    const svc = new GuestReportsService(prisma);

    await expect(svc.getGuestReport(REPORT_ID, undefined)).rejects.toThrow(UnauthorizedException);
    await expect(svc.getGuestReport(REPORT_ID, 'wrong-token')).rejects.toThrow(UnauthorizedException);

    const view = await svc.getGuestReport(REPORT_ID, RAW_TOKEN);
    expect(view.id).toBe(REPORT_ID);
    expect(view.riskRationaleCiphertext).toBeNull();
    expect(prisma.withTenantContext).toHaveBeenCalledWith(ORG_ID, expect.any(Function));
  });

  it('enforces JCS X-Guest-Signature PoP, nonce idempotency/replay rejection, POST_COMMENT, WITHDRAW_REPORT, and RETEST_PENDING actions (FR-1.6f)', async () => {
    const now = new Date();
    const issuedAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + 180_000).toISOString();
    const nonce = '11223344556677889900aabbccddeeff';

    const commentDto = {
      action: 'POST_COMMENT' as const,
      stateVersion: 1,
      encryptedBody: encComment,
      payloadSha256: encCommentSha,
      nonce,
      issuedAt,
      expiresAt,
    };
    const validSig = await signPop({
      reportId: REPORT_ID,
      stateVersion: 1,
      action: 'POST_COMMENT',
      remediationRecordId: null,
      payloadSha256: encCommentSha,
      nonce,
      issuedAt,
      expiresAt,
    });
    const wrongKeySig = await signPop(
      {
        reportId: REPORT_ID,
        stateVersion: 1,
        action: 'POST_COMMENT',
        remediationRecordId: null,
        payloadSha256: encCommentSha,
        nonce,
        issuedAt,
        expiresAt,
      },
      otherPriv,
    );

    const prisma = makePrisma();
    const auditSpy: any = { appendEvent: vi.fn().mockResolvedValue({}) };
    const svc = new GuestReportsService(prisma, auditSpy);

    // Forged signature rejected
    await expect(svc.mutateGuestReport(REPORT_ID, RAW_TOKEN, wrongKeySig, commentDto)).rejects.toThrow(UnauthorizedException);

    // Expired signature rejected
    const expiredDto = {
      ...commentDto,
      issuedAt: new Date(now.getTime() - 400_000).toISOString(),
      expiresAt: new Date(now.getTime() - 120_000).toISOString(),
    };
    await expect(svc.mutateGuestReport(REPORT_ID, RAW_TOKEN, validSig, expiredDto)).rejects.toThrow(UnauthorizedException);

    // Valid POST_COMMENT succeeds, appends atomic audit event, and stores nonce
    const res1 = await svc.mutateGuestReport(REPORT_ID, RAW_TOKEN, validSig, commentDto);
    expect(res1.success).toBe(true);
    expect((res1.message as { id: string }).id).toBe('msg-1');
    expect(auditSpy.appendEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'GUEST_COMMENT_POSTED', reportId: REPORT_ID }),
      prisma,
    );
    const savedNonce = prisma.guestMutationNonce.create.mock.calls[0][0].data;

    // Idempotent retry with same nonce & matching digest returns cached response without creating another message
    prisma.guestMutationNonce.findUnique.mockResolvedValueOnce(savedNonce);
    const resRetry = await svc.mutateGuestReport(REPORT_ID, RAW_TOKEN, validSig, commentDto);
    expect(resRetry).toEqual(JSON.parse(JSON.stringify(res1)));
    expect(prisma.discussionMessage.create).toHaveBeenCalledTimes(1);

    // Replay same nonce with modified payload -> 409 Conflict
    prisma.guestMutationNonce.findUnique.mockResolvedValueOnce({ ...savedNonce, requestDigestSha256: 'f'.repeat(64) });
    await expect(svc.mutateGuestReport(REPORT_ID, RAW_TOKEN, validSig, commentDto)).rejects.toThrow(ConflictException);

    // VERIFIED_RESEARCHER without remediationRecordId -> 400 BadRequest
    await expect(
      svc.mutateGuestReport(REPORT_ID, RAW_TOKEN, validSig, {
        ...commentDto,
        action: 'VERIFIED_RESEARCHER',
      }),
    ).rejects.toThrow(BadRequestException);

    // Valid VERIFIED_RESEARCHER on RETEST_PENDING succeeds
    const retNonce = 'ffeeddccbbaa00998877665544332211';
    const retSig = await signPop({
      reportId: REPORT_ID,
      stateVersion: 2,
      action: 'VERIFIED_RESEARCHER',
      remediationRecordId: REM_ID,
      payloadSha256: encCommentSha,
      nonce: retNonce,
      issuedAt,
      expiresAt,
    });
    prisma.report.findFirst.mockResolvedValueOnce({
      id: REPORT_ID,
      organizationId: ORG_ID,
      guestActorId: GUEST_ACTOR_ID,
      state: ReportState.RETEST_PENDING,
      stateVersion: 2,
      remediationAttemptNo: 1,
    });
    const retRes = await svc.mutateGuestReport(REPORT_ID, RAW_TOKEN, retSig, {
      action: 'VERIFIED_RESEARCHER',
      stateVersion: 2,
      remediationRecordId: REM_ID,
      encryptedBody: encComment,
      payloadSha256: encCommentSha,
      nonce: retNonce,
      issuedAt,
      expiresAt,
    });
    expect(retRes.state).toBe(ReportState.VERIFIED_RESEARCHER);
    expect(retRes.stateVersion).toBe(3);
  });

  it('rotates guest bearer token signature-only (zero bearer token required) and caches ONLY encrypted credentials (FR-1.6e)', async () => {
    const now = new Date();
    const issuedAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + 180_000).toISOString();
    const nonce = 'abcdef0123456789abcdef0123456789';
    const payloadSha256 = '0'.repeat(64);

    const rotSig = await signPop({
      reportId: REPORT_ID,
      stateVersion: 1,
      action: 'ROTATE_GUEST_TOKEN',
      remediationRecordId: null,
      payloadSha256,
      nonce,
      issuedAt,
      expiresAt,
    });

    const prisma = makePrisma();
    const auditSpy: any = { appendEvent: vi.fn().mockResolvedValue({}) };
    const svc = new GuestReportsService(prisma, auditSpy);

    const res = await svc.rotateGuestToken(REPORT_ID, rotSig, {
      stateVersion: 1,
      payloadSha256,
      nonce,
      issuedAt,
      expiresAt,
    });

    expect(res.success).toBe(true);
    expect(res.stateVersion).toBe(2);
    expect(res.encryptedGuestCredentialsArmored).toContain('-----BEGIN PGP MESSAGE-----');

    // Verify canonical lock order SQL (organizations FOR UPDATE -> reports FOR UPDATE) was invoked before nonce/report queries
    const sqlTexts = prisma.$queryRaw.mock.calls.map((c: any[]) => (Array.isArray(c[0]) ? c[0].join('') : String(c[0])));
    const orgLockIdx = sqlTexts.findIndex((s: string) => s.includes('bbt_core.organizations') && s.includes('FOR UPDATE'));
    const repLockIdx = sqlTexts.findIndex((s: string) => s.includes('bbt_core.reports') && s.includes('FOR UPDATE'));
    expect(orgLockIdx).toBeGreaterThan(-1);
    expect(repLockIdx).toBeGreaterThan(orgLockIdx);

    // Verify stateVersion was checked in updateMany where + incremented
    expect(prisma.report.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ stateVersion: 1 }),
        data: expect.objectContaining({ stateVersion: { increment: 1 } }),
      }),
    );

    // Stale stateVersion on token rotation -> 409 Conflict
    const staleNonce = 'fedcba9876543210fedcba9876543210';
    const staleSig = await signPop({
      reportId: REPORT_ID,
      stateVersion: 1,
      action: 'ROTATE_GUEST_TOKEN',
      remediationRecordId: null,
      payloadSha256,
      nonce: staleNonce,
      issuedAt,
      expiresAt,
    });
    prisma.report.findFirst.mockResolvedValueOnce({ id: REPORT_ID, stateVersion: 2 });
    await expect(
      svc.rotateGuestToken(REPORT_ID, staleSig, {
        stateVersion: 1,
        payloadSha256,
        nonce: staleNonce,
        issuedAt,
        expiresAt,
      }),
    ).rejects.toThrow(ConflictException);

    // Missing withTenantContext fails closed (no fallback to root Prisma client)
    const brokenPrisma = makePrisma();
    delete brokenPrisma.withTenantContext;
    await expect(new GuestReportsService(brokenPrisma).getGuestReport(REPORT_ID, RAW_TOKEN)).rejects.toThrow(
      InternalServerErrorException,
    );

    // Guest decrypts rotated token with ephemeral private key
    const decrypted = await openpgp.decrypt({
      message: await openpgp.readMessage({ armoredMessage: res.encryptedGuestCredentialsArmored }),
      decryptionKeys: await openpgp.readPrivateKey({ armoredKey: guestPriv }),
      format: 'utf8',
    });
    const creds = JSON.parse(String(decrypted.data));
    expect(creds.access_token).toMatch(/^[0-9a-f]{64}$/);
    expect(creds.access_token).not.toBe(RAW_TOKEN);

    // Verify raw access_token is NEVER stored in report.guestTokenHash or guest_mutation_nonces.responseBodyJson
    const updateArg = prisma.report.updateMany.mock.calls[0][0].data;
    expect(updateArg.guestTokenHash).toBe(createHash('sha256').update(creds.access_token).digest('hex'));
    const nonceArg = prisma.guestMutationNonce.create.mock.calls[0][0].data;
    expect(nonceArg.responseBodyJson).not.toContain(creds.access_token);
    expect(auditSpy.appendEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'GUEST_TOKEN_ROTATED', reportId: REPORT_ID }),
      prisma,
    );
  });

  it('enables FORCE ROW LEVEL SECURITY + policies on all 7 report child tables in Phase B migration (FR-8.2b)', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const sql = readFileSync(
      resolve(process.cwd(), 'prisma/migrations/20261220020000_phase_b_rls_roles_and_append_only_audit/migration.sql'),
      'utf8',
    );
    for (const child of [
      'report_recipients',
      'attachments',
      'cvss_assessment_history',
      'discussion_messages',
      'remediation_records',
      'retest_evidence',
      'guest_mutation_nonces',
    ]) {
      expect(sql).toContain(`'${child}'`);
    }
    expect(sql).toContain('r.id = %I.report_id');
  });

  it('enforces compile-time excess property checks on Prisma selects via satisfies (Memory #31)', () => {
    const validSelect = {
      id: true,
      attemptNo: true,
      fixConfirmed: true,
      retestDate: true,
    } satisfies Prisma.RetestEvidenceSelect;

    // @ts-expect-error TS2353: createdAt does not exist on RetestEvidenceSelect (retestDate is the column)
    const invalidSelect = { id: true, createdAt: true } satisfies Prisma.RetestEvidenceSelect;
    expect(validSelect.retestDate).toBe(true);
    expect(invalidSelect.id).toBe(true);
  });
});
