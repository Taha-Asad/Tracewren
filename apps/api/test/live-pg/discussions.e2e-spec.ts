/**
 * Live dual-lane encrypted discussions (FR-3.3 / FR-6.x) over HTTP as the runtime role under FORCE RLS.
 * Messages are real OpenPGP v6 (PKESK + SEIPDv2) ciphertexts made with openpgp.js; the API must accept
 * only the exact recipient set for the chosen lane and the current recipient set version.
 * Run by test/live-pg/run-live-pg.sh.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import * as argon2 from 'argon2';
import * as openpgp from 'openpgp';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../../src/app.module.js';
import { computeOpenPgpV6FingerprintFromArmor } from '../../src/keys/keys.service.js';

const APP_URL = process.env.LIVE_PG_APP_URL || '';
const SUPER_URL = process.env.LIVE_PG_SUPER_URL || '';

function assertLocal(url: string, name: string): void {
  if (!url) throw new Error(`${name} must be set (run via test/live-pg/run-live-pg.sh).`);
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing non-local database host');
}

const ORG = '00000000-0000-4000-8000-a1a1a1000001';
const OTHER_ORG = '00000000-0000-4000-8000-a1a1a1000002';
const PROGRAM = '00000000-0000-4000-8000-a1a1a1000003';
const DEFENDER = '00000000-0000-4000-8000-a1a1a1000004';
const OUTSIDER = '00000000-0000-4000-8000-a1a1a1000005';
const REPORT = '00000000-0000-4000-8000-a1a1a1000006';
const PASSWORD = 'Discussion-live-passphrase-2026!';
const V6 = { v6Keys: true, aeadProtect: true } as const;
const ARMOR = '-----BEGIN PGP MESSAGE-----\nx\n-----END PGP MESSAGE-----';

async function v6Key(name: string) {
  return openpgp.generateKey({ type: 'curve25519', userIDs: [{ name }], format: 'object', config: V6 });
}

describe('Live dual-lane encrypted discussions (runtime role, FORCE RLS)', () => {
  let app: NestExpressApplication;
  let superDb: PrismaClient;
  let defenderToken: string;
  let outsiderToken: string;
  let recovery: openpgp.PublicKey;
  let defenderKey: openpgp.PublicKey;
  let guest: openpgp.PublicKey;
  let stranger: openpgp.PublicKey;

  const encryptFor = async (keys: openpgp.PublicKey[], text: string) =>
    String(await openpgp.encrypt({ message: await openpgp.createMessage({ text }), encryptionKeys: keys, config: V6 }));
  const post = (token: string, body: Record<string, unknown>, org = ORG) =>
    request(app.getHttpServer())
      .post(`/api/v1/reports/${REPORT}/discussions`)
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', org)
      .send(body);

  beforeAll(async () => {
    assertLocal(APP_URL, 'LIVE_PG_APP_URL');
    assertLocal(SUPER_URL, 'LIVE_PG_SUPER_URL');
    process.env.DATABASE_URL = APP_URL;
    process.env.DIRECT_DATABASE_URL = APP_URL;
    process.env.TOTP_ENCRYPTION_KEY ??= Buffer.alloc(32, 5).toString('base64');

    const [rk, dk, gk, sk] = await Promise.all([v6Key('Recovery'), v6Key('Defender'), v6Key('Guest'), v6Key('Stranger')]);
    recovery = rk.publicKey;
    defenderKey = dk.publicKey;
    guest = gk.publicKey;
    stranger = sk.publicKey;

    superDb = new PrismaClient({ datasources: { db: { url: SUPER_URL } } });
    const hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    await superDb.organization.createMany({
      data: [
        { id: ORG, name: 'Discuss', slug: 'discuss-live', onboardingCompletedAt: new Date() },
        { id: OTHER_ORG, name: 'Outside', slug: 'outside-live', onboardingCompletedAt: new Date() },
      ],
    });
    await superDb.user.createMany({
      data: [
        { id: DEFENDER, email: 'defender@discuss.test', passwordHash: hash },
        { id: OUTSIDER, email: 'outsider@discuss.test', passwordHash: hash },
      ],
    });
    await superDb.userMembership.createMany({
      data: [
        { userId: DEFENDER, organizationId: ORG, role: 'ORG_ADMIN', status: 'ACTIVE' },
        { userId: OUTSIDER, organizationId: OTHER_ORG, role: 'ORG_OWNER', status: 'ACTIVE' },
      ],
    });
    await superDb.userKey.create({
      data: { userId: DEFENDER, publicKeyArmor: defenderKey.armor(), fingerprint: computeOpenPgpV6FingerprintFromArmor(defenderKey.armor()), isActive: true },
    });
    await superDb.program.create({
      data: { id: PROGRAM, organizationId: ORG, name: 'D', slug: 'discuss-live-prog', recoveryPublicKey: recovery.armor(), policyMarkdown: 'p' },
    });
    await superDb.programDefender.create({ data: { organizationId: ORG, programId: PROGRAM, userId: DEFENDER, isActive: true } });
    await superDb.report.create({
      data: {
        id: REPORT, organizationId: ORG, programId: PROGRAM, displayId: 'D-1', state: 'TRIAGING',
        operationalLabel: 'INJECTION_VULNERABILITY', assetScope: 'd.test', titleCiphertext: ARMOR, encryptedPayload: ARMOR,
        payloadBodySha256: 'd'.repeat(64), guestPublicKey: guest.armor(),
      },
    });

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
    app.set('trust proxy', 1);
    app.setGlobalPrefix('api');
    await app.init();
    const login = async (email: string, ip: string) => {
      const res = await request(app.getHttpServer()).post('/api/auth/login').set('X-Forwarded-For', ip).send({ email, password: PASSWORD });
      expect(res.status).toBe(200);
      return res.body.token as string;
    };
    defenderToken = await login('defender@discuss.test', '198.51.100.250');
    outsiderToken = await login('outsider@discuss.test', '198.51.100.251');
  });

  afterAll(async () => {
    await app?.close();
    await superDb?.$disconnect();
  });

  it('stores each lane only with its exact recipient set and never as plaintext', async () => {
    const version = (await superDb.program.findUniqueOrThrow({ where: { id: PROGRAM } })).recipientSetVersion;
    const internal = await encryptFor([recovery, defenderKey], 'internal triage note');
    const researcher = await encryptFor([recovery, defenderKey, guest], 'question for the researcher');

    const okInternal = await post(defenderToken, { content: internal, recipientSetVersion: version, lane: 'REVIEWER_INTERNAL' });
    expect(okInternal.status).toBe(201);
    const okResearcher = await post(defenderToken, { content: researcher, recipientSetVersion: version, lane: 'RESEARCHER_ORG' });
    expect(okResearcher.status).toBe(201);

    const rows = await superDb.discussionMessage.findMany({ where: { reportId: REPORT }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((r) => r.lane)).toEqual(['REVIEWER_INTERNAL', 'RESEARCHER_ORG']);
    for (const r of rows) {
      expect(r.encryptedBody.startsWith('-----BEGIN PGP MESSAGE-----')).toBe(true);
      expect(r.encryptedBody).not.toContain('triage note');
      expect(r.encryptedBody).not.toContain('researcher');
      expect(r.senderUserId).toBe(DEFENDER); // taken from the session, not the request body
    }
    const audits = await superDb.auditEvent.count({ where: { organizationId: ORG, action: 'DISCUSSION_MESSAGE_POSTED' } });
    expect(audits).toBe(2);
  });

  it('refuses plaintext, stale versions, wrong recipients, lane confusion and other tenants', async () => {
    const version = (await superDb.program.findUniqueOrThrow({ where: { id: PROGRAM } })).recipientSetVersion;
    const before = await superDb.discussionMessage.count({ where: { reportId: REPORT } });
    const internal = await encryptFor([recovery, defenderKey], 'n');
    const researcher = await encryptFor([recovery, defenderKey, guest], 'n');

    expect((await post(defenderToken, { content: 'plain words', recipientSetVersion: version, lane: 'REVIEWER_INTERNAL' })).status).toBe(400);
    expect((await post(defenderToken, { content: internal, recipientSetVersion: version + 1, lane: 'REVIEWER_INTERNAL' })).status).toBe(409);
    // Missing the defender key, or adding an unrelated key, is refused.
    expect((await post(defenderToken, { content: await encryptFor([recovery], 'n'), recipientSetVersion: version, lane: 'REVIEWER_INTERNAL' })).status).toBe(400);
    expect((await post(defenderToken, { content: await encryptFor([recovery, defenderKey, stranger], 'n'), recipientSetVersion: version, lane: 'REVIEWER_INTERNAL' })).status).toBe(400);
    // An internal note the researcher could decrypt, or a researcher message without the researcher, is refused.
    expect((await post(defenderToken, { content: researcher, recipientSetVersion: version, lane: 'REVIEWER_INTERNAL' })).status).toBe(400);
    expect((await post(defenderToken, { content: internal, recipientSetVersion: version, lane: 'RESEARCHER_ORG' })).status).toBe(400);
    expect((await post(defenderToken, { content: internal, recipientSetVersion: version })).status).toBe(400); // no lane
    // Another tenant's member cannot post into this report, with either organization header.
    expect((await post(outsiderToken, { content: internal, recipientSetVersion: version, lane: 'REVIEWER_INTERNAL' })).status).toBe(403);
    expect((await post(outsiderToken, { content: internal, recipientSetVersion: version, lane: 'REVIEWER_INTERNAL' }, OTHER_ORG)).status).toBe(403);

    expect(await superDb.discussionMessage.count({ where: { reportId: REPORT } })).toBe(before);
  });

  it('audit #118 F1: only a recipient of the report may reserve or list attachments, whatever the org role', async () => {
    process.env.R2_BUCKET ??= 'live-test-bucket';
    process.env.R2_ACCESS_KEY_ID ??= 'live-test-key';
    process.env.R2_SECRET_ACCESS_KEY ??= 'live-test-secret';
    process.env.R2_ACCOUNT_ID ??= 'livetest01';
    const reserve = (token: string, org = ORG) =>
      request(app.getHttpServer())
        .post(`/api/v1/reports/${REPORT}/attachments/reserve`)
        .set('Authorization', `Bearer ${token}`)
        .set('x-organization-id', org)
        .send({ exactCiphertextBytes: 2048, ciphertextSha256: 'c'.repeat(64) });
    const r2Used = async () => (await superDb.organization.findUniqueOrThrow({ where: { id: ORG } })).r2UsedBytes;

    // ORG_ADMIN with no key binding on this report: refused, nothing charged or reserved.
    await superDb.reportRecipient.deleteMany({ where: { reportId: REPORT, userId: DEFENDER } });
    const before = await r2Used();
    const denied = await reserve(defenderToken);
    expect(denied.status, JSON.stringify(denied.body)).toBe(403);
    expect(await r2Used()).toBe(before);
    expect(await superDb.uploadReservation.count({ where: { reportId: REPORT } })).toBe(0);
    // Nor may it list download URLs or wrapped file keys (FR-1.2b; recovery path instead).
    const list = await request(app.getHttpServer())
      .get(`/api/v1/reports/${REPORT}/attachments`)
      .set('Authorization', `Bearer ${defenderToken}`)
      .set('x-organization-id', ORG);
    expect(list.status, JSON.stringify(list.body)).toBe(403);
    // A member of another organization cannot reach the report at all.
    expect((await reserve(outsiderToken, OTHER_ORG)).status).toBe(403);
    expect((await reserve(outsiderToken)).status).toBe(403);

    // With a binding the same admin may reserve.
    const key = await superDb.userKey.findFirstOrThrow({ where: { userId: DEFENDER, isActive: true } });
    await superDb.reportRecipient.create({
      data: { reportId: REPORT, userId: DEFENDER, keyFingerprint: key.fingerprint, recipientLane: 'CLASS_C', wrappedSessionKey: 'PKESK_EMBEDDED_IN_MESSAGE' },
    });
    const ok = await reserve(defenderToken);
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(await superDb.uploadReservation.count({ where: { reportId: REPORT } })).toBe(1);
    await superDb.reportRecipient.deleteMany({ where: { reportId: REPORT, userId: DEFENDER } });
  });

  it('FR-3.8b: lists stale reports, serves the inventory only to key holders, and a complete re-wrap clears it', async () => {
    const key = await superDb.userKey.findFirstOrThrow({ where: { userId: DEFENDER, isActive: true } });
    const binding = await superDb.reportRecipient.create({
      data: { reportId: REPORT, userId: DEFENDER, keyFingerprint: key.fingerprint, recipientLane: 'CLASS_C', wrappedSessionKey: 'PKESK_EMBEDDED_IN_MESSAGE' },
    });
    const program = await superDb.program.update({ where: { id: PROGRAM }, data: { recipientSetVersion: { increment: 1 } } });
    const get = (path: string, token = defenderToken, org = ORG) =>
      request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token}`).set('x-organization-id', org);

    const pending = await get('/api/v1/rewrap/pending');
    expect(pending.status, JSON.stringify(pending.body)).toBe(200);
    expect(pending.body).toEqual([expect.objectContaining({ reportId: REPORT, targetRecipientSetVersion: program.recipientSetVersion, callerCanRewrap: true })]);
    const foreign = await get(`/api/v1/reports/${REPORT}/rewrap-inventory`, outsiderToken, OTHER_ORG);
    expect(foreign.status).toBe(403);
    expect(JSON.stringify(foreign.body)).not.toContain('PGP');

    const inv = await get(`/api/v1/reports/${REPORT}/rewrap-inventory`);
    expect(inv.status, JSON.stringify(inv.body)).toBe(200);
    expect(inv.body.defenderKeys.map((k: { fingerprint: string }) => k.fingerprint)).toEqual([key.fingerprint]);
    expect(inv.body).toMatchObject({ targetRecipientSetVersion: program.recipientSetVersion, researcherKeyAvailable: true });
    expect(inv.body).not.toHaveProperty('recipients');
    expect(inv.body.messages.length).toBeGreaterThan(0);

    const fresh = await encryptFor([recovery, defenderKey, guest], 're-encrypted');
    const rewrap = (body: Record<string, unknown>) =>
      request(app.getHttpServer()).post(`/api/v1/reports/${REPORT}/rewrap`).set('Authorization', `Bearer ${defenderToken}`).set('x-organization-id', ORG).send(body);
    const base = {
      targetRecipientSetVersion: program.recipientSetVersion,
      titleCiphertext: fresh,
      encryptedPayload: fresh,
      payloadBodySha256: 'e'.repeat(64),
      recipients: [{ userId: DEFENDER, keyFingerprint: key.fingerprint, recipientLane: 'CLASS_C', wrappedSessionKey: 'PKESK_EMBEDDED_IN_MESSAGE' }],
    };
    // An incomplete inventory is refused.
    expect((await rewrap({ ...base, rewrappedMessages: [] })).status).toBe(409);
    const ok = await rewrap({
      ...base,
      rewrappedMessages: inv.body.messages.map((m: { id: string }) => ({ id: m.id, encryptedBody: fresh, bodySha256: 'f'.repeat(64) })),
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await superDb.report.findUniqueOrThrow({ where: { id: REPORT } })).reportRecipientVersion).toBe(program.recipientSetVersion);
    expect((await get('/api/v1/rewrap/pending')).body).toEqual([]);
    await superDb.reportRecipient.deleteMany({ where: { id: { not: binding.id }, reportId: REPORT, userId: DEFENDER } });
    await superDb.reportRecipient.deleteMany({ where: { reportId: REPORT, userId: DEFENDER } });
  });

  // Runs last: it revokes the defender's key used by the tests above.
  it('FR-3.8a (3): revoking a key needs step-up and removes it from every report under RLS', async () => {
    const key = await superDb.userKey.findFirstOrThrow({ where: { userId: DEFENDER, isActive: true } });
    await superDb.reportRecipient.create({
      data: { reportId: REPORT, userId: DEFENDER, keyFingerprint: key.fingerprint, recipientLane: 'CLASS_C', wrappedSessionKey: 'pkesk' },
    });
    const before = (await superDb.program.findUniqueOrThrow({ where: { id: PROGRAM } })).recipientSetVersion;
    const revoke = () =>
      request(app.getHttpServer()).post(`/api/v1/keys/${key.id}/revoke`).set('Authorization', `Bearer ${defenderToken}`).send({});

    expect((await revoke()).status).toBe(403);
    expect((await superDb.userKey.findUniqueOrThrow({ where: { id: key.id } })).isActive).toBe(true);

    await superDb.session.updateMany({ where: { userId: DEFENDER }, data: { mfaVerifiedAt: new Date() } });
    const res = await revoke();
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ alreadyRevoked: false, rewrapRequired: true });
    expect(res.body.organizations[0]).toMatchObject({ organizationId: ORG, affectedReportIds: [REPORT], removedRecipients: 1 });

    expect(await superDb.reportRecipient.count({ where: { reportId: REPORT, userId: DEFENDER } })).toBe(0);
    expect((await superDb.program.findUniqueOrThrow({ where: { id: PROGRAM } })).recipientSetVersion).toBe(before + 1);
    expect((await superDb.userKey.findUniqueOrThrow({ where: { id: key.id } })).isActive).toBe(false);
    expect(await superDb.auditEvent.count({ where: { organizationId: ORG, action: 'USER_KEY_REVOKED' } })).toBe(1);

    const again = await revoke();
    expect(again.body).toMatchObject({ alreadyRevoked: true });
  });
});
