import { keyPacketFor } from '../setup/key-packet.js';
/**
 * Runtime-role integration suite (run by test/live-pg/run-live-pg.sh, never on its own).
 * The Nest auth stack connects as `bbt_live_app`, a LOGIN member of bbt_app_runtime
 * (NOSUPERUSER, NOBYPASSRLS), so FORCE RLS is in effect exactly as in production.
 * Fixtures are written through a separate superuser client.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import * as argon2 from 'argon2';
import * as crypto from 'crypto';
import * as openpgp from 'openpgp';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../../src/app.module.js';
import { PrismaService } from '../../src/database/prisma.service.js';
import { PgThrottlerStorage } from '../../src/database/pg-throttler.storage.js';
import { parseOpenPgpV6EncryptedMessage } from '../../src/crypto/openpgp-envelope.helper.js';
import { signCronRequest } from '../../src/cron/cron-auth.js';

const APP_URL = process.env.LIVE_PG_APP_URL || '';
const SUPER_URL = process.env.LIVE_PG_SUPER_URL || '';

function assertLocal(url: string, name: string): void {
  if (!url) throw new Error(`${name} must be set (run via test/live-pg/run-live-pg.sh).`);
  const host = new URL(url).hostname;
  if (!['127.0.0.1', 'localhost'].includes(host)) {
    throw new Error(`Refusing to run against non-local host ${host}`);
  }
}

const ORG_A = '00000000-0000-4000-8000-0000000000c1';
const ORG_B = '00000000-0000-4000-8000-0000000000c2';
const USER_A = '00000000-0000-4000-8000-0000000000c9';
const PASSWORD = 'RuntimeRolePassword123!';

describe('Live runtime role (bbt_app_runtime, FORCE RLS): login, session guard and /me', () => {
  let app: NestExpressApplication;
  let superDb: PrismaClient;

  beforeAll(async () => {
    assertLocal(APP_URL, 'LIVE_PG_APP_URL');
    assertLocal(SUPER_URL, 'LIVE_PG_SUPER_URL');
    process.env.DATABASE_URL = APP_URL;
    process.env.DIRECT_DATABASE_URL = APP_URL;
    process.env.TOTP_ENCRYPTION_KEY = Buffer.alloc(32, 5).toString('base64');
    process.env.R2_BUCKET = 'bbt-live-test-vault';
    process.env.R2_ACCESS_KEY_ID = 'live-test-ak';
    process.env.R2_SECRET_ACCESS_KEY = 'live-test-sk';
    process.env.R2_ACCOUNT_ID = 'acctlive01';
    process.env.CRON_HMAC_SECRET = 'live-cron-secret-'.padEnd(48, 'x');

    superDb = new PrismaClient({ datasources: { db: { url: SUPER_URL } } });
    await superDb.organization.createMany({
      data: [
        { id: ORG_A, name: 'Runtime A', slug: 'runtime-a', onboardingCompletedAt: new Date() },
        { id: ORG_B, name: 'Runtime B', slug: 'runtime-b', onboardingCompletedAt: new Date() },
      ],
    });
    await superDb.user.create({
      data: {
        id: USER_A,
        email: 'runtime-a@tenant.test',
        passwordHash: await argon2.hash(PASSWORD, { type: argon2.argon2id }),
      },
    });
    await superDb.userMembership.create({
      data: { userId: USER_A, organizationId: ORG_A, role: 'ORG_OWNER', status: 'ACTIVE' },
    });

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
    app.set('trust proxy', 1);
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await superDb?.$disconnect();
  });

  it('connects as a role that cannot bypass RLS', async () => {
    const runtimeDb = new PrismaClient({ datasources: { db: { url: APP_URL } } });
    try {
      const rows = await runtimeDb.$queryRaw<Array<{ super: boolean; bypass: boolean }>>`
        SELECT rolsuper AS super, rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user`;
      expect(rows[0]).toEqual({ super: false, bypass: false });
      // Without any context the runtime role sees no memberships at all.
      expect(await runtimeDb.userMembership.count()).toBe(0);
    } finally {
      await runtimeDb.$disconnect();
    }
  });

  it('logs in, then the session guard and /me resolve only the user’s own tenant', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.201')
      .send({ email: 'runtime-a@tenant.test', password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.memberships.map((m: any) => m.organizationSlug)).toEqual(['runtime-a']);

    const me = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.memberships.map((m: any) => m.organizationSlug)).toEqual(['runtime-a']);
    expect(JSON.stringify(me.body)).not.toContain('runtime-b');
  });

  it('rejects a forged session token', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${'f'.repeat(64)}`);
    expect(res.status).toBe(401);
  });

  it('BYP-018: executes workspace program, report, discussion, remediation, and retest endpoints under bbt_app_runtime with FORCE RLS', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.202')
      .send({ email: 'runtime-a@tenant.test', password: PASSWORD });
    expect(login.status).toBe(200);
    const token = login.body.token as string;

    // FR-3.6: onboarding left ORG_A with a program holding the real organization recovery key.
    const orgRecovery = await openpgp.generateKey({
      type: 'curve25519',
      userIDs: [{ name: 'Runtime Org Recovery' }],
      format: 'object',
      config: { v6Keys: true, aeadProtect: true },
    });
    await superDb.program.create({
      data: {
        organizationId: ORG_A,
        name: 'Onboarding Program',
        slug: 'runtime-onboarding',
        recoveryPublicKey: orgRecovery.publicKey.armor(),
        policyMarkdown: 'Safe harbor.',
      },
    });

    // FR-1.3c (1): activating a program without a fresh TOTP step-up is refused.
    const noStepUp = await request(app.getHttpServer())
      .post('/api/v1/programs')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({ name: 'Core Runtime Program', slug: 'runtime-core', visibility: 'PUBLIC', recoveryPublicKey: 'attacker-key' });
    expect(noStepUp.status).toBe(403);
    expect(noStepUp.body.code).toBe('MFA_STEP_UP_REQUIRED');
    expect(await superDb.program.count({ where: { slug: 'runtime-core' } })).toBe(0);

    await superDb.session.updateMany({ where: { userId: USER_A }, data: { mfaVerifiedAt: new Date() } });

    // Create & read program in ORG_A (it inherits the org recovery key; the request key is ignored)
    const createdProg = await request(app.getHttpServer())
      .post('/api/v1/programs')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({
        name: 'Core Runtime Program', slug: 'runtime-core', visibility: 'PUBLIC', recoveryPublicKey: 'attacker-key',
        inScope: ['https://app.runtime-a.test'], outOfScope: ['Third-party status page'],
      });
    expect(createdProg.status).toBe(201);
    expect(createdProg.body.success).toBe(true);
    expect(createdProg.body.program.recoveryPublicKey).toBe(orgRecovery.publicKey.armor());

    const programs = await request(app.getHttpServer())
      .get('/api/v1/programs')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A);
    expect(programs.status).toBe(200);
    expect(programs.body.some((p: any) => p.slug === 'runtime-core')).toBe(true);

    // FR-1.5a / FR-2.4: public discovery works for an anonymous visitor under the runtime role
    // (no tenant context) through the definer directory, with structured scope and no counts.
    await superDb.program.create({
      data: {
        organizationId: ORG_A, name: 'Private Program', slug: 'runtime-private', visibility: 'INVITE_ONLY',
        recoveryPublicKey: orgRecovery.publicKey.armor(), policyMarkdown: 'Private.',
      },
    });
    const directory = await request(app.getHttpServer()).get('/api/v1/public/programs').expect(200);
    const listed = directory.body.find((p: any) => p.slug === 'runtime-core');
    expect(listed).toMatchObject({
      inScope: ['https://app.runtime-a.test'],
      outOfScope: ['Third-party status page'],
      organization: { slug: 'runtime-a' },
    });
    expect(directory.body.some((p: any) => p.slug === 'runtime-private')).toBe(false);
    expect(JSON.stringify(directory.body)).not.toMatch(/recoveryPublicKey|activeReportsCount/);
    const one = await request(app.getHttpServer()).get('/api/v1/public/programs/RUNTIME-CORE').expect(200);
    expect(one.body.slug).toBe('runtime-core');
    await request(app.getHttpServer()).get('/api/v1/public/programs/runtime-private').expect(404);

    // Create & read report in ORG_A
    const createdRep = await request(app.getHttpServer())
      .post('/api/v1/reports')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({
        programSlug: 'runtime-core',
        title: 'Runtime RLS report',
        summary: 'Encrypted body payload',
        severity: 'High',
        cvss: 7.5,
      });
    expect(createdRep.status).toBe(201);
    const reportUuid = createdRep.body.report.uuid as string;

    const reports = await request(app.getHttpServer())
      .get('/api/v1/reports')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A);
    expect(reports.status).toBe(200);
    expect(reports.body.items.some((r: any) => r.uuid === reportUuid)).toBe(true);

    // Discussion post & read under RLS. Messages must be OpenPGP v6 encrypted in the browser to exactly the
    // current recipient set and carry its recipientSetVersion, so give the program a real recovery key first.
    const recovery = await openpgp.generateKey({
      type: 'curve25519',
      userIDs: [{ name: 'Runtime Recovery' }],
      format: 'object',
      // Same preferences as the browser generator: v6 key advertising SEIPDv2 (AEAD), so messages use the v6 envelope.
      config: { v6Keys: true, aeadProtect: true },
    });
    const prog = await superDb.program.update({
      where: { slug: 'runtime-core' },
      data: { recoveryPublicKey: recovery.publicKey.armor() },
      select: { recipientSetVersion: true },
    });
    const internalCiphertext = String(
      await openpgp.encrypt({
        message: await openpgp.createMessage({ text: 'Triaging under FORCE RLS' }),
        encryptionKeys: recovery.publicKey,
        config: { v6Keys: true, aeadProtect: true },
      }),
    );

    const staleMsg = await request(app.getHttpServer())
      .post(`/api/v1/reports/${reportUuid}/discussions`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({ content: internalCiphertext, lane: 'REVIEWER_INTERNAL', recipientSetVersion: prog.recipientSetVersion + 1 });
    expect(staleMsg.status).toBe(409);

    const plaintextMsg = await request(app.getHttpServer())
      .post(`/api/v1/reports/${reportUuid}/discussions`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({ content: 'Triaging under FORCE RLS', lane: 'REVIEWER_INTERNAL', recipientSetVersion: prog.recipientSetVersion });
    expect(plaintextMsg.status).toBe(400);

    const postedMsg = await request(app.getHttpServer())
      .post(`/api/v1/reports/${reportUuid}/discussions`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({ content: internalCiphertext, lane: 'REVIEWER_INTERNAL', recipientSetVersion: prog.recipientSetVersion });
    expect(postedMsg.status).toBe(201);

    const msgs = await request(app.getHttpServer())
      .get(`/api/v1/reports/${reportUuid}/discussions`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A);
    expect(msgs.status).toBe(200);
    expect(msgs.body).toHaveLength(1);

    // FR-6.1: remediation can only be recorded once the report is ACCEPTED (this one is still new). The full
    // propose -> deploy -> retest loop runs in test/live-pg/core-loop.e2e-spec.ts; FR-6.3 config evidence below.
    const rem = await request(app.getHttpServer())
      .post(`/api/v1/reports/${reportUuid}/remediation`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({ status: 'DEPLOYED', commitSha: 'a'.repeat(40), targetBranch: 'main', deploymentEnv: 'Production', deployedVersion: 'v1' });
    expect(rem.status).toBe(409);
    expect(await superDb.remediationRecord.count({ where: { reportId: reportUuid } })).toBe(0);

    // The legacy unaudited retest route is gone; closures go through PATCH /reports/:id/state
    // (covered end to end in test/live-pg/core-loop.e2e-spec.ts).
    const retest = await request(app.getHttpServer())
      .post(`/api/v1/reports/${reportUuid}/retest`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({ outcome: 'PASS', notes: 'plaintext' });
    expect(retest.status).toBe(404);

    // Defenders read & cross-tenant isolation against ORG_B
    const defenders = await request(app.getHttpServer())
      .get('/api/v1/defenders')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A);
    expect(defenders.status).toBe(200);

    // FR-3.5b/c: R2 encrypted attachment reserve -> R2 HEAD fail-closed (404) -> verified HEAD (200) commit -> list under bbt_app_runtime FORCE RLS
    const reserveAttachment = () =>
      request(app.getHttpServer())
        .post(`/api/v1/reports/${reportUuid}/attachments/reserve`)
        .set('Authorization', `Bearer ${token}`)
        .set('x-organization-id', ORG_A)
        .send({ exactCiphertextBytes: 4096, ciphertextSha256: 'b'.repeat(64) });
    // Audit #118 F1: the owner role alone does not allow adding to a report; a recipient binding does.
    expect((await reserveAttachment()).status).toBe(403);
    const ownerUser = await superDb.user.findUniqueOrThrow({ where: { email: 'runtime-a@tenant.test' } });
    await superDb.reportRecipient.create({
      data: { reportId: reportUuid, userId: ownerUser.id, keyFingerprint: 'f'.repeat(64), recipientLane: 'CLASS_C', wrappedSessionKey: 'PKESK_EMBEDDED_IN_MESSAGE' },
    });
    const reserve = await reserveAttachment();
    expect(reserve.status).toBe(201);
    expect(reserve.body.uploadUrl).toContain('X-Amz-Signature=');

    const origFetchAtt = globalThis.fetch;
    let r2HeadCount = 0;
    const r2HeadSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.includes('r2.cloudflarestorage.com') && init?.method === 'HEAD') {
        r2HeadCount += 1;
        if (r2HeadCount === 1) {
          return new Response(null, { status: 404 });
        }
        return new Response(null, { status: 200, headers: { 'content-length': '4096' } });
      }
      return origFetchAtt(input, init);
    });

    try {
      // Missing object in R2 fails closed before commit
      const missingCommit = await request(app.getHttpServer())
        .post(`/api/v1/reports/${reportUuid}/attachments/commit`)
        .set('Authorization', `Bearer ${token}`)
        .set('x-organization-id', ORG_A)
        .send({
          reservationId: reserve.body.reservationId,
          originalFilenameCiphertext: '-----BEGIN PGP MESSAGE-----\nPOC_PNG\n-----END PGP MESSAGE-----',
          encryptedFileKeyPacket: keyPacketFor('ab'.repeat(32)),
        });
      expect(missingCommit.status).toBe(503);

      // After R2 HEAD confirms 200 OK + exact Content-Length, commit succeeds
      const commit = await request(app.getHttpServer())
        .post(`/api/v1/reports/${reportUuid}/attachments/commit`)
        .set('Authorization', `Bearer ${token}`)
        .set('x-organization-id', ORG_A)
        .send({
          reservationId: reserve.body.reservationId,
          originalFilenameCiphertext: '-----BEGIN PGP MESSAGE-----\nPOC_PNG\n-----END PGP MESSAGE-----',
          encryptedFileKeyPacket: keyPacketFor('ab'.repeat(32)),
        });
      expect(commit.status).toBe(201);
      expect(commit.body.success).toBe(true);
    } finally {
      r2HeadSpy.mockRestore();
    }

    const listedAtts = await request(app.getHttpServer())
      .get(`/api/v1/reports/${reportUuid}/attachments`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A);
    expect(listedAtts.status).toBe(200);
    expect(listedAtts.body).toHaveLength(1);
    expect(listedAtts.body[0].downloadUrl).toContain('X-Amz-Signature=');

    // BYP-018: Unauthenticated public program directory under bbt_app_runtime FORCE RLS
    const publicList = await request(app.getHttpServer()).get('/api/v1/public/programs');
    expect(publicList.status).toBe(200);
    expect(Array.isArray(publicList.body)).toBe(true);
    expect(publicList.body.some((p: any) => p.slug === 'runtime-core')).toBe(true);

    const publicBySlug = await request(app.getHttpServer()).get('/api/v1/public/programs/runtime-core');
    expect(publicBySlug.status).toBe(200);
    expect(publicBySlug.body.slug).toBe('runtime-core');
    expect(publicBySlug.body.organization?.slug).toBe('runtime-a');

    // FR-1.3 / FR-8.2c: Registered hunter "My Reports" under bbt_app_runtime FORCE RLS
    // 1. Positive HTTP call with authenticated session
    const myHunterReports = await request(app.getHttpServer())
      .get('/api/v1/hunter/reports')
      .set('Authorization', `Bearer ${token}`);
    expect(myHunterReports.status).toBe(200);
    expect(Array.isArray(myHunterReports.body)).toBe(true);
    expect(myHunterReports.body.every((r: any) => r.programSlug === 'runtime-core')).toBe(true);

    // 2. Negative DB-boundary tests (FR-8.2c): bbt_app_runtime cannot forge identity even by reading bbt_core.sessions
    const runtimePrisma = app.get(PrismaService);
    const otherUserId = '99999999-9999-4999-8999-999999999999';
    // (a) Matching-pair attack: read the stored token_hash directly from bbt_core.sessions as bbt_app_runtime,
    // set app.current_user_id = session.user_id, and pass that stolen hash -> MUST return 0 rows (preimage required).
    const stolenSessions = await runtimePrisma.$queryRaw<Array<{ user_id: string; token_hash: string }>>`
      SELECT user_id, token_hash FROM bbt_core.sessions WHERE user_id = ${ownerUser.id}::uuid LIMIT 1
    `;
    expect(stolenSessions).toHaveLength(1);
    const matchingPairAttackRows = await runtimePrisma.withUserContext(stolenSessions[0].user_id, (tx) =>
      tx.$queryRaw<unknown[]>`SELECT * FROM bbt_core.fn_list_hunter_reports(${stolenSessions[0].token_hash})`,
    );
    expect(matchingPairAttackRows).toEqual([]);
    // (b) No user context GUC -> 0 rows even with the real raw token
    const noCtxRows = await runtimePrisma.$queryRaw<unknown[]>`
      SELECT * FROM bbt_core.fn_list_hunter_reports(${token})
    `;
    expect(noCtxRows).toEqual([]);
    // (c) Mismatched user context GUC -> 0 rows even with Hunter A's real raw token
    const mismatchRows = await runtimePrisma.withUserContext(otherUserId, (tx) =>
      tx.$queryRaw<unknown[]>`SELECT * FROM bbt_core.fn_list_hunter_reports(${token})`,
    );
    expect(mismatchRows).toEqual([]);
    // (d) Bogus raw token -> 0 rows even with Hunter A's own user context GUC
    const bogusTokenRows = await runtimePrisma.withUserContext(ownerUser.id, (tx) =>
      tx.$queryRaw<unknown[]>`SELECT * FROM bbt_core.fn_list_hunter_reports(${'not-a-valid-session-token'})`,
    );
    expect(bogusTokenRows).toEqual([]);

    // BYP-018: Invitation send & outbox read under bbt_app_runtime FORCE RLS
    const inviteRes = await request(app.getHttpServer())
      .post('/api/v1/invitations/send')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({
        email: 'new-defender@tenant.test',
        role: 'TRIAGER',
        programName: 'Core Runtime Program',
        programSlug: 'runtime-core',
      });
    expect(inviteRes.status).toBe(200);
    expect(inviteRes.body.success).toBe(true);

    const outboxRes = await request(app.getHttpServer())
      .get('/api/v1/invitations/outbox')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A);
    expect(outboxRes.status).toBe(200);
    expect(outboxRes.body.length).toBeGreaterThanOrEqual(1);
    expect(outboxRes.body[0].recipientEmail).toBe('new-defender@tenant.test');

    const crossTenant = await request(app.getHttpServer())
      .get('/api/v1/reports')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_B);
    expect(crossTenant.status).toBe(403);
  });

  it('BYP-003: verifies live PostgreSQL public guest submission (Turnstile fail-closed, plaintext reject, stale version 409, CoI 403, valid OpenPGP v6 submit & session replay 409)', async () => {
    const recoveryKp = await openpgp.generateKey({
      type: 'curve25519',
      userIDs: [{ name: 'Recovery', email: 'rec@runtime-a.test' }],
      config: { v6Keys: true, aeadProtect: true },
    });
    const guestKp = await openpgp.generateKey({
      type: 'curve25519',
      userIDs: [{ name: 'Guest', email: 'guest@researcher.test' }],
      config: { v6Keys: true, aeadProtect: true },
    });
    const prog = await superDb.program.update({
      where: { slug: 'runtime-core' },
      data: { recoveryPublicKey: recoveryKp.publicKey },
    });

    process.env.TURNSTILE_SECRET_KEY = 'live-test-turnstile-secret';
    const origFetch = globalThis.fetch;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.includes('turnstile/v0/siteverify')) {
        const bodyStr = String(init?.body ?? '');
        const ok = bodyStr.includes('valid-turnstile-token');
        return new Response(JSON.stringify({ success: ok }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return origFetch(input, init);
    });

    try {
      // 1. Invalid Turnstile token fails closed
      const badTurnstile = await request(app.getHttpServer())
        .post('/api/v1/submission-sessions')
        .set('X-Forwarded-For', '198.51.100.210')
        .send({ organizationId: ORG_A, programId: prog.id, turnstileToken: 'invalid-token' });
      expect([400, 403]).toContain(badTurnstile.status);

      // 2. Valid Turnstile token issues a single-use SubmissionSession
      const sessRes = await request(app.getHttpServer())
        .post('/api/v1/submission-sessions')
        .set('X-Forwarded-For', '198.51.100.210')
        .send({ organizationId: ORG_A, programId: prog.id, turnstileToken: 'valid-turnstile-token' });
      expect(sessRes.status).toBe(201);
      const sessionToken = sessRes.body.sessionToken as string;
      expect(sessionToken).toMatch(/^[0-9a-f]{64}$/);

      // 3. Plaintext (non-OpenPGP) payload rejected with 400
      const plainRes = await request(app.getHttpServer())
        .post('/api/reports/submit')
        .set('X-Forwarded-For', '198.51.100.210')
        .send({
          organizationId: ORG_A,
          programId: prog.id,
          submissionSessionToken: sessionToken,
          recipientSetVersion: prog.recipientSetVersion,
          guestPublicKey: guestKp.publicKey,
          operationalLabel: 'INJECTION_VULNERABILITY',
          assetScope: 'https://api.runtime-a.test',
          titleCiphertext: 'plaintext title',
          encryptedPayload: 'plaintext body',
          payloadBodySha256: 'a'.repeat(64),
        });
      expect(plainRes.status).toBe(400);

      // Build valid OpenPGP v6 encrypted title + payload for recovery + guest keys
      const v6Cfg = { v6Keys: true, aeadProtect: true, preferredCompressionAlgorithm: openpgp.enums.compression.uncompressed };
      const encKeys = await Promise.all([
        openpgp.readKey({ armoredKey: recoveryKp.publicKey }),
        openpgp.readKey({ armoredKey: guestKp.publicKey }),
      ]);
      const titleArmored = String(
        await openpgp.encrypt({ message: await openpgp.createMessage({ text: 'Live BYP-003 Title' }), encryptionKeys: encKeys, format: 'armored', config: v6Cfg }),
      );
      const bodyArmored = String(
        await openpgp.encrypt({ message: await openpgp.createMessage({ text: 'Live BYP-003 Body' }), encryptionKeys: encKeys, format: 'armored', config: v6Cfg }),
      );
      const { seipdv2BodySha256: bodySha } = parseOpenPgpV6EncryptedMessage(bodyArmored);

      // 4. Stale recipientSetVersion rejected with 409
      const staleRes = await request(app.getHttpServer())
        .post('/api/reports/submit')
        .set('X-Forwarded-For', '198.51.100.210')
        .send({
          organizationId: ORG_A,
          programId: prog.id,
          submissionSessionToken: sessionToken,
          recipientSetVersion: prog.recipientSetVersion + 99,
          guestPublicKey: guestKp.publicKey,
          operationalLabel: 'INJECTION_VULNERABILITY',
          assetScope: 'https://api.runtime-a.test',
          titleCiphertext: titleArmored,
          encryptedPayload: bodyArmored,
          payloadBodySha256: bodySha,
        });
      expect(staleRes.status).toBe(409);

      // 5. Conflict-of-Interest: authenticated ORG_A owner cannot submit to own org (403)
      const login = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', '198.51.100.211')
        .send({ email: 'runtime-a@tenant.test', password: PASSWORD });
      const coiRes = await request(app.getHttpServer())
        .post('/api/reports/submit')
        .set('Authorization', `Bearer ${login.body.token}`)
        .set('X-Forwarded-For', '198.51.100.211')
        .send({
          organizationId: ORG_A,
          programId: prog.id,
          submissionSessionToken: sessionToken,
          recipientSetVersion: prog.recipientSetVersion,
          guestPublicKey: guestKp.publicKey,
          operationalLabel: 'INJECTION_VULNERABILITY',
          assetScope: 'https://api.runtime-a.test',
          titleCiphertext: titleArmored,
          encryptedPayload: bodyArmored,
          payloadBodySha256: bodySha,
        });
      expect(coiRes.status).toBe(403);

      // 6. Valid encrypted guest submission succeeds (201), stores only SHA-256 token hash, and writes audit row
      const okRes = await request(app.getHttpServer())
        .post('/api/reports/submit')
        .set('X-Forwarded-For', '198.51.100.210')
        .send({
          organizationId: ORG_A,
          programId: prog.id,
          submissionSessionToken: sessionToken,
          recipientSetVersion: prog.recipientSetVersion,
          guestPublicKey: guestKp.publicKey,
          operationalLabel: 'INJECTION_VULNERABILITY',
          assetScope: 'https://api.runtime-a.test',
          titleCiphertext: titleArmored,
          encryptedPayload: bodyArmored,
          payloadBodySha256: bodySha,
        });
      expect(okRes.status).toBe(201);
      expect(okRes.body.encryptedGuestCredentialsArmored).toContain('-----BEGIN PGP MESSAGE-----');
      expect(okRes.body.access_token).toBeUndefined();
      expect(okRes.body.accessToken).toBeUndefined();

      const storedReport = await superDb.report.findUnique({ where: { id: okRes.body.report?.id ?? okRes.body.id } });
      expect(storedReport?.guestTokenHash).toMatch(/^[0-9a-f]{64}$/);

      // 7. Replaying consumed session with a different payload returns 409
      const replayRes = await request(app.getHttpServer())
        .post('/api/reports/submit')
        .set('X-Forwarded-For', '198.51.100.210')
        .send({
          organizationId: ORG_A,
          programId: prog.id,
          submissionSessionToken: sessionToken,
          recipientSetVersion: prog.recipientSetVersion,
          guestPublicKey: guestKp.publicKey,
          operationalLabel: 'INJECTION_VULNERABILITY',
          assetScope: 'https://different.runtime-a.test',
          titleCiphertext: titleArmored,
          encryptedPayload: bodyArmored,
          payloadBodySha256: bodySha,
        });
      expect(replayRes.status).toBe(409);
    } finally {
      fetchSpy.mockRestore();
      delete process.env.TURNSTILE_SECRET_KEY;
    }
  });

  it('FR-8.3: shares rate-limit counters in PostgreSQL across independent PgThrottlerStorage instances under bbt_app_runtime', async () => {
    const runtimeA = new PrismaClient({ datasources: { db: { url: APP_URL } } });
    const runtimeB = new PrismaClient({ datasources: { db: { url: APP_URL } } });
    try {
      const storeA = new PgThrottlerStorage(runtimeA as any);
      const storeB = new PgThrottlerStorage(runtimeB as any);
      const key = `shared-bucket-${Date.now()}`;

      const h1 = await storeA.increment(key, 60_000, 2, 60_000, 'default');
      const h2 = await storeB.increment(key, 60_000, 2, 60_000, 'default');
      const h3 = await storeA.increment(key, 60_000, 2, 60_000, 'default');

      expect(h1.totalHits).toBe(1);
      expect(h1.isBlocked).toBe(false);
      expect(h2.totalHits).toBe(2);
      expect(h2.isBlocked).toBe(false);
      expect(h3.totalHits).toBe(3);
      expect(h3.isBlocked).toBe(true);
      expect(h3.timeToBlockExpire).toBeGreaterThanOrEqual(1);
    } finally {
      await runtimeA.$disconnect();
      await runtimeB.$disconnect();
    }
  });

  it('Audit #113 F1 (FR-6.3) & FR-5.3–5.5/7.5: configHash plaintext trust boundary, duplicate linking, capacity pause, SLA sweeps, and outbox dispatch under bbt_app_runtime', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.205')
      .send({ email: 'runtime-a@tenant.test', password: PASSWORD })
      .expect(200);
    const token = loginRes.body.token as string;
    expect(token).toBeTruthy();

    // Seed a program + two reports in ORG_A for FR-6.3, FR-5.3, FR-5.5, FR-7.5 testing
    const prog = await superDb.program.create({
      data: {
        organizationId: ORG_A,
        name: 'SLA & Config Program',
        slug: 'sla-config-prog',
        visibility: 'PUBLIC',
        recoveryPublicKey: '-----BEGIN PGP PUBLIC KEY BLOCK-----\nrecovery\n-----END PGP PUBLIC KEY BLOCK-----',
        policyMarkdown: '# Safe Harbor Policy\nScope: api.runtime-a.test',
      },
    });
    const programId = prog.id;

    const repPrimary = await superDb.report.create({
      data: {
        organizationId: ORG_A,
        programId,
        displayId: 'BBT-SLA-1',
        state: 'ACCEPTED',
        operationalLabel: 'CONFIGURATION_INTEGRITY',
        assetScope: 'api.runtime-a.test',
        titleCiphertext: '-----BEGIN PGP MESSAGE-----\nprimary\n-----END PGP MESSAGE-----',
        encryptedPayload: '-----BEGIN PGP MESSAGE-----\nprimary-body\n-----END PGP MESSAGE-----',
        payloadBodySha256: '1'.repeat(64),
        slaRemediationDue: new Date(Date.now() + 86_400_000),
      },
    });

    const repDup = await superDb.report.create({
      data: {
        organizationId: ORG_A,
        programId,
        displayId: 'BBT-SLA-2',
        hunterId: USER_A,
        state: 'TRIAGING',
        operationalLabel: 'CONFIGURATION_INTEGRITY',
        assetScope: 'api.runtime-a.test',
        titleCiphertext: '-----BEGIN PGP MESSAGE-----\ndup\n-----END PGP MESSAGE-----',
        encryptedPayload: '-----BEGIN PGP MESSAGE-----\ndup-body\n-----END PGP MESSAGE-----',
        payloadBodySha256: '2'.repeat(64),
      },
    });

    // --- Audit #113 F1 (FR-6.3): Zero-knowledge plaintext configHash trust boundary ---
    const plaintextConfig = 'server { listen 443 ssl; ssl_protocols TLSv1.3; }';
    const plaintextHash = crypto.createHash('sha256').update(plaintextConfig, 'utf8').digest('hex');
    const keypair = await openpgp.generateKey({
      type: 'curve25519',
      userIDs: [{ name: 'Live Defender', email: 'runtime-a@tenant.test' }],
      config: { v6Keys: true },
    });
    const publicKey = await openpgp.readKey({ armoredKey: keypair.publicKey });
    const encryptedConfig = (await openpgp.encrypt({
      message: await openpgp.createMessage({ text: plaintextConfig }),
      encryptionKeys: [publicKey],
      config: { preferredCompressionAlgorithm: openpgp.enums.compression.uncompressed },
    })) as string;
    const ciphertextHash = crypto.createHash('sha256').update(encryptedConfig.trim(), 'utf8').digest('hex');

    // (a) Raw plaintext artifact must be rejected (400)
    await request(app.getHttpServer())
      .post(`/api/v1/reports/${repPrimary.id}/remediation`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({
        evidenceType: 'CONFIG_INFRASTRUCTURE',
        configHash: plaintextHash,
        configArtifactCiphertext: plaintextConfig,
      })
      .expect(400);

    // (b) Submitting configHash === sha256(ciphertext) must be rejected (400)
    await request(app.getHttpServer())
      .post(`/api/v1/reports/${repPrimary.id}/remediation`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({
        evidenceType: 'CONFIG_INFRASTRUCTURE',
        configHash: ciphertextHash,
        configArtifactCiphertext: encryptedConfig,
      })
      .expect(400);

    // (c) Browser-style plaintext configHash + OpenPGP v6 ciphertext with a proof file succeeds (201)
    const proofFile = await superDb.attachment.create({ data: { reportId: repPrimary.id, r2ObjectKey: 'proof-cfg', originalFilenameCiphertext: 'n', fileBytes: 1n, ciphertextSha256: 'd'.repeat(64), encryptedFileKeyPacket: 'k', area: 'FIX_PROOF' } });
    const validRemRes = await request(app.getHttpServer())
      .post(`/api/v1/reports/${repPrimary.id}/remediation`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({
        evidenceType: 'CONFIG_INFRASTRUCTURE',
        configHash: plaintextHash, proofAttachmentIds: [proofFile.id],
        configArtifactCiphertext: encryptedConfig,
      })
      .expect(201);
    expect(validRemRes.body.remediation?.configHash ?? validRemRes.body.configHash).toBe(plaintextHash);

    // --- FR-5.5a: duplicate linking runs through the audited lifecycle transition only ---
    const transition = (id: string, body: Record<string, unknown>) =>
      request(app.getHttpServer())
        .patch(`/api/v1/reports/${id}/state`)
        .set('Authorization', `Bearer ${token}`)
        .set('x-organization-id', ORG_A)
        .send(body);
    await request(app.getHttpServer())
      .post(`/api/v1/reports/${repDup.id}/duplicate`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({ duplicateOfReportId: repPrimary.id })
      .expect(404);
    const v0 = repDup.stateVersion;
    await transition(repDup.id, { targetState: 'DUPLICATE', expectedStateVersion: v0, duplicateOfReportId: repDup.id }).expect(400);
    // Encrypted transition fields must be real OpenPGP v6 ciphertext, never plaintext.
    await transition(repDup.id, {
      targetState: 'DUPLICATE',
      expectedStateVersion: v0,
      duplicateOfReportId: repPrimary.id,
      rejectionReasonCiphertext: 'same bug as BBT-SLA-1',
    }).expect(400);
    const dupRes = await transition(repDup.id, { targetState: 'DUPLICATE', expectedStateVersion: v0, duplicateOfReportId: repPrimary.id }).expect(200);
    expect(dupRes.body).toMatchObject({ toState: 'DUPLICATE', stateVersion: v0 + 1 });
    expect((await superDb.report.findUniqueOrThrow({ where: { id: repDup.id } })).duplicateOfReportId).toBe(repPrimary.id);

    // A duplicate cannot be the canonical parent of another report.
    const repDup2 = await superDb.report.create({
      data: {
        organizationId: ORG_A,
        programId,
        displayId: 'BBT-SLA-3',
        state: 'TRIAGING',
        operationalLabel: 'CONFIGURATION_INTEGRITY',
        assetScope: 'api.runtime-a.test',
        titleCiphertext: '-----BEGIN PGP MESSAGE-----\ndup2\n-----END PGP MESSAGE-----',
        encryptedPayload: '-----BEGIN PGP MESSAGE-----\ndup2-body\n-----END PGP MESSAGE-----',
        payloadBodySha256: '3'.repeat(64),
      },
    });
    await transition(repDup2.id, { targetState: 'DUPLICATE', expectedStateVersion: repDup2.stateVersion, duplicateOfReportId: repDup.id }).expect(409);

    // FR-7.6: reopening keeps the mandatory Class C justification.
    const { publicKey: recipientKey } = await openpgp.generateKey({
      type: 'curve25519',
      userIDs: [{ name: 'Program Recipient' }],
      format: 'object',
      config: { v6Keys: true, aeadProtect: true },
    });
    const justification = String(
      await openpgp.encrypt({
        message: await openpgp.createMessage({ text: 'Regressed in 2.3.1; reopening for triage.' }),
        encryptionKeys: recipientKey,
        config: { v6Keys: true, aeadProtect: true },
      }),
    );
    await transition(repDup.id, { targetState: 'TRIAGING', expectedStateVersion: v0 + 1 }).expect(400);
    const reopened = await transition(repDup.id, { targetState: 'TRIAGING', expectedStateVersion: v0 + 1, auditJustificationCiphertext: justification });
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
    const kept = await superDb.reportTransitionJustification.findMany({ where: { reportId: repDup.id } });
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ fromState: 'DUPLICATE', toState: 'TRIAGING', stateVersion: v0 + 2, justificationCiphertext: justification });
    // The runtime role may add justifications and re-encrypt them (FR-3.8b), never rewrite the record or delete it.
    const appendOnlyDb = new PrismaClient({ datasources: { db: { url: APP_URL } } });
    try {
      await expect(
        appendOnlyDb.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_catalog.set_config('app.current_tenant_id', ${ORG_A}, true)`;
          await tx.$executeRaw`UPDATE bbt_core.report_transition_justifications SET to_state = 'ACCEPTED' WHERE report_id = ${repDup.id}::uuid`;
        }),
      ).rejects.toThrow(/permission denied/i);
      await expect(
        appendOnlyDb.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_catalog.set_config('app.current_tenant_id', ${ORG_A}, true)`;
          await tx.$executeRaw`DELETE FROM bbt_core.report_transition_justifications WHERE report_id = ${repDup.id}::uuid`;
        }),
      ).rejects.toThrow(/permission denied/i);
    } finally {
      await appendOnlyDb.$disconnect();
    }

    // Manual capacity-pause endpoint is removed (FR-8.4 quota SAVEPOINT + cron resume only)
    await request(app.getHttpServer())
      .post(`/api/v1/reports/${repPrimary.id}/capacity-pause`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({ paused: true })
      .expect(404);

    // --- FR-7.5: Scheduled SLA timeout sweeps (NEED_MORE_INFO & RETEST_PENDING) ---
    const pastDue = new Date(Date.now() - 60_000);
    const expiredInfo = await superDb.report.create({
      data: {
        organizationId: ORG_A,
        programId,
        displayId: 'BBT-EXP-INFO',
        hunterId: USER_A,
        state: 'NEED_MORE_INFO',
        operationalLabel: 'INJECTION_VULNERABILITY',
        assetScope: 'api.runtime-a.test',
        titleCiphertext: '-----BEGIN PGP MESSAGE-----\nexp-info\n-----END PGP MESSAGE-----',
        encryptedPayload: '-----BEGIN PGP MESSAGE-----\nexp-info-body\n-----END PGP MESSAGE-----',
        payloadBodySha256: '3'.repeat(64),
        infoTimeoutDue: pastDue,
      },
    });
    const expiredRetest = await superDb.report.create({
      data: {
        organizationId: ORG_A,
        programId,
        displayId: 'BBT-EXP-RETEST',
        hunterId: USER_A,
        state: 'RETEST_PENDING',
        operationalLabel: 'INJECTION_VULNERABILITY',
        assetScope: 'api.runtime-a.test',
        titleCiphertext: '-----BEGIN PGP MESSAGE-----\nexp-retest\n-----END PGP MESSAGE-----',
        encryptedPayload: '-----BEGIN PGP MESSAGE-----\nexp-retest-body\n-----END PGP MESSAGE-----',
        payloadBodySha256: '4'.repeat(64),
        retestTimeoutDue: pastDue,
      },
    });

    // The manual sweep route is gone (Table 2.2: cron only); the signed hourly endpoint closes them.
    await request(app.getHttpServer()).post('/api/cron/lifecycle-evaluate').send({}).expect(401);
    const cronTs = String(Math.floor(Date.now() / 1000));
    const cronBody = '{}';
    const cronRes = await request(app.getHttpServer())
      .post('/api/cron/lifecycle-evaluate')
      .set('Content-Type', 'application/json')
      .set('X-Cron-Timestamp', cronTs)
      .set('X-Cron-Signature', signCronRequest(process.env.CRON_HMAC_SECRET!, cronTs, cronBody))
      .send(cronBody)
      .expect(200);
    expect(cronRes.body.status).toBe('ok');
    expect(cronRes.body.deadlines_applied).toBeGreaterThanOrEqual(2);
    const closed = await superDb.report.findMany({
      where: { id: { in: [expiredInfo.id, expiredRetest.id] } },
      select: { id: true, state: true },
    });
    expect(Object.fromEntries(closed.map((r) => [r.id, r.state]))).toEqual({
      [expiredInfo.id]: 'CLOSED_INCOMPLETE',
      [expiredRetest.id]: 'CLOSED_UNVERIFIED_TIMEOUT',
    });

    // --- FR-5.4: the same cron run delivered the queued Class A notifications ---
    expect(cronRes.body.notifications_sent).toBeGreaterThanOrEqual(3);
    expect(await superDb.notificationOutbox.count({ where: { organizationId: ORG_A, status: 'PENDING' } })).toBe(0);

    // --- Audit #132 N5 / F8: Live PostgreSQL outbox lease prevents concurrent double-send ---
    const leasedRow = await superDb.notificationOutbox.create({
      data: {
        organizationId: ORG_A,
        reportId: repDup.id,
        eventType: 'REPORT_DUPLICATE',
        recipientEmail: 'lease-check@tenant.test',
        payloadJson: '{"eventType":"REPORT_DUPLICATE"}',
        status: 'PENDING',
      },
      select: { id: true },
    });
    await superDb.$executeRaw`
      UPDATE bbt_core.notification_outbox
      SET claim_expires_at = NOW() + INTERVAL '5 minutes'
      WHERE id = ${leasedRow.id}::uuid
    `;
    const skippedDispatch = await request(app.getHttpServer())
      .post('/api/v1/notifications/dispatch')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({ limit: 10 })
      .expect(200);
    expect(skippedDispatch.body.processed).toBe(0);
    expect(skippedDispatch.body.sent).toBe(0);

    // Once the lease expires, the dispatcher claims, delivers, and clears claim_expires_at.
    await superDb.$executeRaw`
      UPDATE bbt_core.notification_outbox
      SET claim_expires_at = NOW() - INTERVAL '1 second'
      WHERE id = ${leasedRow.id}::uuid
    `;
    const claimedDispatch = await request(app.getHttpServer())
      .post('/api/v1/notifications/dispatch')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({ limit: 10 })
      .expect(200);
    expect(claimedDispatch.body.processed).toBe(1);
    expect(claimedDispatch.body.sent).toBe(1);
    const afterLease = await superDb.$queryRaw<Array<{ status: string; claim_expires_at: Date | null }>>`
      SELECT status::text AS status, claim_expires_at
      FROM bbt_core.notification_outbox
      WHERE id = ${leasedRow.id}::uuid
    `;
    expect(afterLease[0]).toEqual({ status: 'SENT', claim_expires_at: null });

    // --- Audit #135 N12: Live PostgreSQL mid-flight lease takeover cannot be overwritten by stale worker ---
    const stolenRow = await superDb.notificationOutbox.create({
      data: {
        organizationId: ORG_A,
        reportId: repDup.id,
        eventType: 'REPORT_DUPLICATE',
        recipientEmail: 'takeover-check@tenant.test',
        payloadJson: '{"eventType":"REPORT_DUPLICATE"}',
        status: 'PENDING',
      },
      select: { id: true },
    });
    const newOwnerLease = new Date(Date.now() + 30 * 60 * 1000);
    const prismaSvc = app.get(PrismaService);
    const origWithTenant = prismaSvc.withTenantContext.bind(prismaSvc);
    let interceptedFirstCall = false;
    const takeoverSpy = vi
      .spyOn(prismaSvc, 'withTenantContext')
      .mockImplementation(async (orgId: string, fn: any) => {
        const result = await origWithTenant(orgId, fn);
        if (!interceptedFirstCall && Array.isArray(result) && result.some((r: any) => r?.id === stolenRow.id)) {
          interceptedFirstCall = true;
          // Simulate another dispatcher taking over the lease right after Phase 1 commits.
          await superDb.$executeRaw`
            UPDATE bbt_core.notification_outbox
            SET claim_expires_at = ${newOwnerLease}::timestamptz(3)
            WHERE id = ${stolenRow.id}::uuid
          `;
        }
        return result;
      });
    try {
      const staleDispatch = await request(app.getHttpServer())
        .post('/api/v1/notifications/dispatch')
        .set('Authorization', `Bearer ${token}`)
        .set('x-organization-id', ORG_A)
        .send({ limit: 10 })
        .expect(200);
      expect(staleDispatch.body.processed).toBe(1);
      expect(staleDispatch.body.sent).toBe(0);
    } finally {
      takeoverSpy.mockRestore();
    }
    const afterTakeover = await superDb.$queryRaw<Array<{ status: string; claim_expires_at: Date | null }>>`
      SELECT status::text AS status, claim_expires_at
      FROM bbt_core.notification_outbox
      WHERE id = ${stolenRow.id}::uuid
    `;
    expect(afterTakeover[0].status).toBe('PENDING');
    expect(afterTakeover[0].claim_expires_at?.getTime()).toBe(newOwnerLease.getTime());
    // Clean up stolenRow so subsequent assertions see clean state
    await superDb.notificationOutbox.delete({ where: { id: stolenRow.id } });

    // The admin dispatch route still works and finds nothing left to send.
    const dispatchRes = await request(app.getHttpServer())
      .post('/api/v1/notifications/dispatch')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', ORG_A)
      .send({ limit: 50 })
      .expect(200);
    expect(dispatchRes.body).toMatchObject({ processed: 0, sent: 0, failed: 0 });
  });
});
