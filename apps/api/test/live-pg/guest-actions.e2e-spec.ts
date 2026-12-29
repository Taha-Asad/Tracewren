/**
 * Live guest post-submission actions (FR-1.2b, FR-1.6e-f) under FORCE RLS
 * (run by test/live-pg/run-live-pg.sh, never on its own).
 * GuestReportsService and AuditService connect as `bbt_live_app` (member of bbt_app_runtime,
 * NOSUPERUSER, NOBYPASSRLS). Fixtures are written through a separate superuser client.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { PrismaClient, ReportState } from '@prisma/client';
import { createHash } from 'node:crypto';
import * as openpgp from 'openpgp';
import { ReportsModule } from '../../src/reports/reports.module.js';
import { GuestReportsService } from '../../src/reports/guest-reports.service.js';
import { AuditService } from '../../src/audit/audit.service.js';
import { buildCanonicalGuestPopMessage, type GuestPopPayloadInput } from '../../src/crypto/guest-signature.helper.js';
import { parseOpenPgpV6EncryptedMessage } from '../../src/crypto/openpgp-envelope.helper.js';

const APP_URL = process.env.LIVE_PG_APP_URL || '';
const SUPER_URL = process.env.LIVE_PG_SUPER_URL || '';

function assertLocal(url: string, name: string): void {
  if (!url) throw new Error(`${name} must be set (run via test/live-pg/run-live-pg.sh).`);
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing non-local database host');
}

const ORG = '00000000-0000-4000-8000-0000000000e1';
const PROGRAM = '00000000-0000-4000-8000-0000000000e2';
const REPORT = '00000000-0000-4000-8000-0000000000e3';
const GUEST = '00000000-0000-4000-8000-0000000000e4';
const REM_OLD = '00000000-0000-4000-8000-0000000000e5';
const REM_ACTIVE = '00000000-0000-4000-8000-0000000000e6';
const REPORT2 = '00000000-0000-4000-8000-0000000000e7';
const REM2 = '00000000-0000-4000-8000-0000000000e8';
const TOKEN = 'b'.repeat(64);
const TOKEN2 = 'd'.repeat(64);
const GUEST2 = '00000000-0000-4000-8000-0000000000e9'; // guest_actor_id is unique per report
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const nonce = () => createHash('sha256').update(Math.random().toString()).digest('hex').slice(0, 32);

describe('Live guest actions (bbt_app_runtime, FORCE RLS): locks, nonce idempotency, rotation CAS, audit', () => {
  let superDb: PrismaClient;
  let svc: GuestReportsService;
  let audit: AuditService;
  let close: () => Promise<void>;
  let guestPub: string;
  let guestPriv: string;
  let enc: string;
  let encSha: string;
  let liveToken = TOKEN;

  async function sign(p: Omit<GuestPopPayloadInput, 'issuedAt' | 'expiresAt'>) {
    const issuedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 120_000).toISOString();
    const input = { ...p, issuedAt, expiresAt };
    const sig = String(
      await openpgp.sign({
        message: await openpgp.createMessage({ text: buildCanonicalGuestPopMessage(input) }),
        signingKeys: await openpgp.readPrivateKey({ armoredKey: guestPriv }),
        detached: true,
        format: 'armored',
      }),
    );
    return { sig, issuedAt, expiresAt };
  }

  async function rotate(stateVersion: number, n = nonce()) {
    const payloadSha256 = '0'.repeat(64);
    const { sig, issuedAt, expiresAt } = await sign({ reportId: REPORT, stateVersion, action: 'ROTATE_GUEST_TOKEN', remediationRecordId: null, payloadSha256, nonce: n });
    return svc.rotateGuestToken(REPORT, sig, { stateVersion, payloadSha256, nonce: n, issuedAt, expiresAt });
  }

  beforeAll(async () => {
    assertLocal(APP_URL, 'LIVE_PG_APP_URL');
    assertLocal(SUPER_URL, 'LIVE_PG_SUPER_URL');
    process.env.DATABASE_URL = APP_URL;
    process.env.DIRECT_DATABASE_URL = APP_URL;

    const cfg: openpgp.PartialConfig = { v6Keys: true, aeadProtect: true };
    const g = await openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'guest', email: 'guest@anon.invalid' }], format: 'armored', config: cfg });
    guestPub = g.publicKey;
    guestPriv = g.privateKey;
    enc = String(
      await openpgp.encrypt({
        message: await openpgp.createMessage({ text: 'retest notes' }),
        encryptionKeys: await openpgp.readKey({ armoredKey: guestPub }),
        format: 'armored',
        config: cfg,
      }),
    );
    encSha = parseOpenPgpV6EncryptedMessage(enc).seipdv2BodySha256;

    superDb = new PrismaClient({ datasources: { db: { url: SUPER_URL } } });
    await superDb.organization.create({ data: { id: ORG, name: 'Guest Org', slug: 'guest-org', onboardingCompletedAt: new Date() } });
    await superDb.program.create({
      data: { id: PROGRAM, organizationId: ORG, name: 'Guest VDP', slug: 'guest-vdp', recoveryPublicKey: guestPub, policyMarkdown: 'policy' },
    });
    await superDb.report.create({
      data: {
        id: REPORT,
        organizationId: ORG,
        programId: PROGRAM,
        guestActorId: GUEST,
        guestTokenHash: sha(TOKEN),
        guestPublicKey: guestPub,
        state: ReportState.RETEST_PENDING,
        remediationAttemptNo: 2,
        operationalLabel: 'DATA_EXFILTRATION',
        assetScope: 'https://guest.example',
        titleCiphertext: enc,
        encryptedPayload: enc,
        payloadBodySha256: encSha,
      },
    });
    await superDb.report.create({
      data: {
        id: REPORT2,
        organizationId: ORG,
        programId: PROGRAM,
        guestActorId: GUEST2,
        guestTokenHash: sha(TOKEN2),
        guestPublicKey: guestPub,
        state: ReportState.RETEST_PENDING,
        remediationAttemptNo: 1,
        operationalLabel: 'DATA_EXFILTRATION',
        assetScope: 'https://guest.example/2',
        titleCiphertext: enc,
        encryptedPayload: enc,
        payloadBodySha256: encSha,
      },
    });
    await superDb.remediationRecord.createMany({
      data: [
        { id: REM2, reportId: REPORT2, attemptNo: 1, evidenceType: 'CODE_COMMIT', status: 'DEPLOYED' },
        { id: REM_OLD, reportId: REPORT, attemptNo: 1, evidenceType: 'CODE_COMMIT' },
        { id: REM_ACTIVE, reportId: REPORT, attemptNo: 2, evidenceType: 'CODE_COMMIT', status: 'DEPLOYED' },
      ],
    });

    const moduleRef = await Test.createTestingModule({ imports: [ReportsModule] }).compile();
    await moduleRef.init();
    svc = moduleRef.get(GuestReportsService);
    audit = moduleRef.get(AuditService);
    close = () => moduleRef.close();
  });

  afterAll(async () => {
    await close?.();
    await superDb?.$disconnect();
  });

  it('reads the guest view through the definer lookup + tenant context, and rejects a wrong token', async () => {
    const view = await svc.getGuestReport(REPORT, TOKEN);
    expect(view.id).toBe(REPORT);
    expect(view.riskRationaleCiphertext).toBeNull();
    await expect(svc.getGuestReport(REPORT, 'c'.repeat(64))).rejects.toThrow(UnauthorizedException);
  });

  it('posts a signed comment once; a same-nonce replay returns the cached response without a second write', async () => {
    const n = nonce();
    const { sig, issuedAt, expiresAt } = await sign({ reportId: REPORT, stateVersion: 1, action: 'POST_COMMENT', remediationRecordId: null, payloadSha256: encSha, nonce: n });
    const dto = { action: 'POST_COMMENT' as const, stateVersion: 1, payloadSha256: encSha, encryptedBody: enc, nonce: n, issuedAt, expiresAt };
    const first = await svc.mutateGuestReport(REPORT, TOKEN, sig, dto);
    const replay = await svc.mutateGuestReport(REPORT, TOKEN, sig, dto);
    expect(replay).toEqual(JSON.parse(JSON.stringify(first)));
    expect(await superDb.discussionMessage.count({ where: { reportId: REPORT } })).toBe(1);
    expect(await superDb.guestMutationNonce.count({ where: { reportId: REPORT } })).toBe(1);
  });

  it('serializes two concurrent rotations on the same stateVersion: exactly one wins, the other gets 409', async () => {
    const results = await Promise.allSettled([rotate(1), rotate(1)]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0].reason).toBeInstanceOf(ConflictException);

    const report = await superDb.report.findUniqueOrThrow({ where: { id: REPORT } });
    expect(report.stateVersion).toBe(2);
    // The old bearer token is dead; the winner's encrypted credentials carry the live one.
    await expect(svc.getGuestReport(REPORT, TOKEN)).rejects.toThrow(UnauthorizedException);
    const winner = (ok[0] as PromiseFulfilledResult<{ encryptedGuestCredentialsArmored: string }>).value;
    const creds = JSON.parse(
      String(
        (
          await openpgp.decrypt({
            message: await openpgp.readMessage({ armoredMessage: winner.encryptedGuestCredentialsArmored }),
            decryptionKeys: await openpgp.readPrivateKey({ armoredKey: guestPriv }),
            format: 'utf8',
          })
        ).data,
      ),
    );
    expect(report.guestTokenHash).toBe(sha(creds.access_token));
    expect((await svc.getGuestReport(REPORT, creds.access_token)).id).toBe(REPORT);
    liveToken = creds.access_token;
  });

  it('refuses a retest bound to the earlier attempt, accepts the active one, and keeps the audit chain valid', async () => {
    const attempt = async (rem: string) => {
      const n = nonce();
      const { sig, issuedAt, expiresAt } = await sign({ reportId: REPORT, stateVersion: 2, action: 'VERIFIED_RESEARCHER', remediationRecordId: rem, payloadSha256: encSha, nonce: n });
      return svc.mutateGuestReport(REPORT, liveToken, sig, {
        action: 'VERIFIED_RESEARCHER', stateVersion: 2, remediationRecordId: rem, payloadSha256: encSha, encryptedBody: enc, nonce: n, issuedAt, expiresAt,
      });
    };
    await expect(attempt(REM_OLD)).rejects.toThrow(ConflictException);
    expect(await superDb.retestEvidence.count({ where: { reportId: REPORT } })).toBe(0);

    const res = await attempt(REM_ACTIVE);
    expect(res.state).toBe(ReportState.VERIFIED_RESEARCHER);
    const report = await superDb.report.findUniqueOrThrow({ where: { id: REPORT } });
    expect(report).toMatchObject({ state: ReportState.VERIFIED_RESEARCHER, stateVersion: 3 });
    const evidence = await superDb.retestEvidence.findMany({ where: { reportId: REPORT } });
    expect(evidence).toHaveLength(1);
    expect(evidence[0].remediationRecordId).toBe(REM_ACTIVE);

    // comment + rotation + verification = 3 audit rows, chained and signed.
    expect(await superDb.auditEvent.count({ where: { organizationId: ORG } })).toBe(3);
    const chain = await audit.verifyOrganizationChain(ORG, 'guest-org');
    expect(chain.valid).toBe(true);
  });

  it('RETEST_FAILED loops the report back to ACCEPTED with fixConfirmed=false evidence and a RETEST_FAILED audit row', async () => {
    const n = nonce();
    const { sig, issuedAt, expiresAt } = await sign({ reportId: REPORT2, stateVersion: 1, action: 'RETEST_FAILED', remediationRecordId: REM2, payloadSha256: encSha, nonce: n });
    const res = await svc.mutateGuestReport(REPORT2, TOKEN2, sig, {
      action: 'RETEST_FAILED', stateVersion: 1, remediationRecordId: REM2, payloadSha256: encSha, encryptedBody: enc, nonce: n, issuedAt, expiresAt,
    });
    expect(res).toMatchObject({ state: ReportState.ACCEPTED, stateVersion: 2 });
    expect(await superDb.report.findUniqueOrThrow({ where: { id: REPORT2 } })).toMatchObject({ state: ReportState.ACCEPTED, stateVersion: 2 });
    const evidence = await superDb.retestEvidence.findMany({ where: { reportId: REPORT2 } });
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({ fixConfirmed: false, remediationRecordId: REM2, verifierGuestActorId: GUEST2 });
    const row = await superDb.auditEvent.findFirst({ where: { reportId: REPORT2 }, orderBy: { tenantSeqNo: 'desc' } });
    // from/to states are committed into event_digest only (no columns; audit 83 F4a), so assert the stored columns.
    expect(row).toMatchObject({ action: 'RETEST_FAILED', actorType: 'GUEST', actorGuestActorId: GUEST2, organizationId: ORG });
    expect((await audit.verifyOrganizationChain(ORG, 'guest-org')).valid).toBe(true);
  });

  it('rejects an in-flight mutation whose token was revoked by a rotation committed while it waited for the lock', async () => {
    const before = await superDb.report.findUniqueOrThrow({ where: { id: REPORT } });
    const n = nonce();
    const { sig, issuedAt, expiresAt } = await sign({ reportId: REPORT, stateVersion: before.stateVersion, action: 'POST_COMMENT', remediationRecordId: null, payloadSha256: encSha, nonce: n });
    const dto = { action: 'POST_COMMENT' as const, stateVersion: before.stateVersion, payloadSha256: encSha, encryptedBody: enc, nonce: n, issuedAt, expiresAt };
    const commentsBefore = await superDb.discussionMessage.count({ where: { reportId: REPORT } });

    let inflight!: Promise<unknown>;
    // Superuser tx takes the same canonical locks, lets the guest request pass its pre-tx token check and
    // block on the lock, then swaps the token hash only (stateVersion unchanged) and commits.
    await superDb.$transaction(async (t) => {
      await t.$queryRaw`SELECT id FROM bbt_core.organizations WHERE id = ${ORG}::uuid FOR UPDATE`;
      await t.$queryRaw`SELECT id FROM bbt_core.reports WHERE id = ${REPORT}::uuid FOR UPDATE`;
      inflight = svc.mutateGuestReport(REPORT, liveToken, sig, dto);
      inflight.catch(() => undefined);
      await new Promise((r) => setTimeout(r, 750));
      await t.$executeRaw`UPDATE bbt_core.reports SET guest_token_hash = ${sha('revoked-by-rotation')} WHERE id = ${REPORT}::uuid`;
    }, { timeout: 10_000 });

    await expect(inflight).rejects.toThrow(UnauthorizedException);
    expect(await superDb.discussionMessage.count({ where: { reportId: REPORT } })).toBe(commentsBefore);
    expect(await superDb.guestMutationNonce.count({ where: { reportId: REPORT, nonce: n } })).toBe(0);
  });
});
