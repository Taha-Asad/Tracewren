/**
 * Live SCR-09 account flows and the registered-researcher intake branch, over HTTP as the runtime role:
 * researcher registration with a browser-made v6 key, a signed-in submission that must be encrypted to that
 * key, and a single-use password reset that deletes every session (FR-1.3b).
 * Run by test/live-pg/run-live-pg.sh.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import * as openpgp from 'openpgp';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../../src/app.module.js';
import { EmailService } from '../../src/email/email.service.js';
import { computeOpenPgpV6FingerprintFromArmor } from '../../src/keys/keys.service.js';
import { parseOpenPgpV6EncryptedMessage } from '../../src/crypto/openpgp-envelope.helper.js';
import { encryptSlackWebhook } from '../../src/crypto/secret-envelope.util.js';
import { SlaAndNotificationsService } from '../../src/notifications/sla-and-notifications.service.js';

const APP_URL = process.env.LIVE_PG_APP_URL || '';
const SUPER_URL = process.env.LIVE_PG_SUPER_URL || '';
const ORG = '00000000-0000-4000-8000-acc000000001';
const PROGRAM = '00000000-0000-4000-8000-acc000000002';
const DEFENDER = '00000000-0000-4000-8000-acc000000003';
const V6 = { v6Keys: true, aeadProtect: true } as const;
const PASSWORD = 'Researcher-live-passphrase-2026';

function assertLocal(url: string, name: string): void {
  if (!url) throw new Error(`${name} must be set (run via test/live-pg/run-live-pg.sh).`);
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing non-local database host');
}
const v6Key = (name: string) => openpgp.generateKey({ type: 'curve25519', userIDs: [{ name }], format: 'object', config: V6 });
const sessionCookie = (res: request.Response) =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('caulvyn_session='))?.split(';')[0] ?? '';

describe('Live account flows and registered-researcher intake (runtime role)', () => {
  let app: NestExpressApplication;
  let superDb: PrismaClient;
  let recovery: openpgp.PublicKey;
  let defender: openpgp.PublicKey;
  let researcher: Awaited<ReturnType<typeof v6Key>>;
  const sentMail: Array<{ to: string; templateData: { link: string } }> = [];

  beforeAll(async () => {
    assertLocal(APP_URL, 'LIVE_PG_APP_URL');
    assertLocal(SUPER_URL, 'LIVE_PG_SUPER_URL');
    process.env.DATABASE_URL = APP_URL;
    process.env.DIRECT_DATABASE_URL = APP_URL;
    process.env.TOTP_ENCRYPTION_KEY ??= Buffer.alloc(32, 5).toString('base64');
    process.env.TURNSTILE_SECRET_KEY = 'live-test-turnstile-secret';
    const origFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: any) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (url.includes('turnstile/v0/siteverify')) return new Response(JSON.stringify({ success: true }), { status: 200 });
      return origFetch(input, init);
    });

    const [rk, dk] = await Promise.all([v6Key('Recovery'), v6Key('Defender')]);
    recovery = rk.publicKey;
    defender = dk.publicKey;
    researcher = await v6Key('Researcher');

    superDb = new PrismaClient({ datasources: { db: { url: SUPER_URL } } });
    await superDb.organization.create({ data: { id: ORG, name: 'Acc', slug: 'accounts-live', onboardingCompletedAt: new Date() } });
    await superDb.user.create({ data: { id: DEFENDER, email: 'defender@accounts.test', passwordHash: 'x' } });
    await superDb.userMembership.create({ data: { userId: DEFENDER, organizationId: ORG, role: 'ORG_ADMIN', status: 'ACTIVE' } });
    await superDb.userKey.create({
      data: { userId: DEFENDER, publicKeyArmor: defender.armor(), fingerprint: computeOpenPgpV6FingerprintFromArmor(defender.armor()), isActive: true },
    });
    await superDb.program.create({
      data: { id: PROGRAM, organizationId: ORG, name: 'A', slug: 'accounts-live-prog', recoveryPublicKey: recovery.armor(), policyMarkdown: 'p', visibility: 'PUBLIC' },
    });
    await superDb.programDefender.create({ data: { organizationId: ORG, programId: PROGRAM, userId: DEFENDER, isActive: true } });

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EmailService)
      .useValue({ sendTemplatedMail: async (m: (typeof sentMail)[number]) => (sentMail.push(m), true) })
      .compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
    app.set('trust proxy', 1);
    app.setGlobalPrefix('api');
    // Same request validation as main.ts, so the DTO rules (password length, token format) are exercised.
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: false } }));
    await app.init();
  }, 120_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    delete process.env.TURNSTILE_SECRET_KEY;
    await app?.close();
    await superDb?.$disconnect();
  });

  let bearer = '';

  it('registers a researcher with their public key and signs them in; a second registration is refused', async () => {
    const armor = researcher.publicKey.armor();
    const body = { email: 'Alex@Researcher.test', password: PASSWORD, publicKeyArmor: armor, fingerprint: computeOpenPgpV6FingerprintFromArmor(armor) };
    const res = await request(app.getHttpServer()).post('/api/auth/register').set('X-Forwarded-For', '198.51.100.40').send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(sessionCookie(res)).toMatch(/^caulvyn_session=[0-9a-f]{64}$/);
    // The test app has no cookie parser (main.ts adds it); the same token goes as a Bearer header.
    bearer = `Bearer ${res.body.token}`;
    expect(res.body.memberships).toEqual([]);
    const user = await superDb.user.findUniqueOrThrow({ where: { email: 'alex@researcher.test' }, include: { keys: true } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.keys.map((k) => k.fingerprint)).toEqual([body.fingerprint]);

    const me = await request(app.getHttpServer()).get('/api/auth/me').set('Authorization', bearer);
    expect(me.status).toBe(200);
    const again = await request(app.getHttpServer()).post('/api/auth/register').set('X-Forwarded-For', '198.51.100.40').send(body);
    expect(again.status).toBe(409);
    const weak = await request(app.getHttpServer()).post('/api/auth/register').set('X-Forwarded-For', '198.51.100.40').send({ ...body, email: 'b@r.test', password: 'short' });
    expect(weak.status).toBe(400);
  });

  it('a signed-in submission must be encrypted to the researcher key, which becomes the report researcher key', async () => {
    const version = (await superDb.program.findUniqueOrThrow({ where: { id: PROGRAM } })).recipientSetVersion;
    const submit = async (keys: openpgp.PublicKey[], extra: Record<string, unknown> = {}) => {
      const sess = await request(app.getHttpServer())
        .post('/api/v1/submission-sessions')
        .set('X-Forwarded-For', '198.51.100.41')
        .send({ organizationId: ORG, programId: PROGRAM, turnstileToken: 'valid-turnstile-token' });
      expect(sess.status, JSON.stringify(sess.body)).toBe(201);
      const enc = async (text: string) =>
        String(await openpgp.encrypt({ message: await openpgp.createMessage({ text }), encryptionKeys: keys, config: V6 }));
      const payload = await enc('steps');
      return request(app.getHttpServer())
        .post('/api/reports/submit')
        .set('Authorization', bearer)
        .set('X-Forwarded-For', '198.51.100.41')
        .send({
          organizationId: ORG,
          programId: PROGRAM,
          submissionSessionToken: sess.body.sessionToken,
          recipientSetVersion: version,
          operationalLabel: 'INJECTION_VULNERABILITY',
          assetScope: 'https://accounts.test',
          titleCiphertext: await enc('title'),
          encryptedPayload: payload,
          payloadBodySha256: parseOpenPgpV6EncryptedMessage(payload).seipdv2BodySha256,
          ...extra,
        });
    };
    const missing = await submit([recovery, defender]);
    expect(missing.status).toBe(400);
    expect(JSON.stringify(missing.body)).toMatch(/registered public key/);

    // BR-5.3: with a team webhook configured, the submission queues one Class A Slack row under RLS.
    await superDb.organization.update({
      where: { id: ORG },
      data: { slackWebhookCipher: encryptSlackWebhook('https://hooks.slack.com/services/T0ABCDEF/B0ABCDEF/abcdefghijklmnopqrstuvwx') },
    });
    const ok = await submit([recovery, defender, researcher.publicKey]);
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.encryptedGuestCredentialsArmored ?? null).toBeNull();
    const report = await superDb.report.findUniqueOrThrow({ where: { id: ok.body.report.id } });
    const key = await superDb.userKey.findFirstOrThrow({ where: { user: { email: 'alex@researcher.test' } } });
    expect(report).toMatchObject({ hunterId: key.userId, submitterKeyId: key.id, guestPublicKey: key.publicKeyArmor, guestTokenHash: null });

    const slackRows = await superDb.notificationOutbox.findMany({ where: { organizationId: ORG, channel: 'SLACK' } });
    expect(slackRows).toHaveLength(1);
    expect(slackRows[0]).toMatchObject({ reportId: report.id, eventType: 'REPORT_SUBMITTED', recipientEmail: 'org-webhook', status: 'PENDING' });
    expect(slackRows[0].payloadJson).not.toContain('PGP');
    // Delivery as the runtime role (dry run under test) decrypts the webhook and marks the row sent.
    const delivered = await app.get(SlaAndNotificationsService).deliverPendingOutbox(ORG, 25);
    expect(delivered).toMatchObject({ processed: 1, sent: 1, failed: 0 });
    expect((await superDb.notificationOutbox.findUniqueOrThrow({ where: { id: slackRows[0].id } })).status).toBe('SENT');
  });

  it('a reset link works once, sets the new password and signs out every session', async () => {
    const unknown = await request(app.getHttpServer()).post('/api/auth/password-reset/request').set('X-Forwarded-For', '198.51.100.42').send({ email: 'nobody@researcher.test' });
    expect(unknown.status).toBe(202);
    expect(sentMail).toHaveLength(0);

    const res = await request(app.getHttpServer()).post('/api/auth/password-reset/request').set('X-Forwarded-For', '198.51.100.42').send({ email: 'alex@researcher.test' });
    expect(res.status).toBe(202);
    expect(unknown.body).toEqual(res.body);
    await vi.waitFor(() => expect(sentMail).toHaveLength(1));
    const token = new URL(sentMail[0].templateData.link).searchParams.get('token')!;
    const stored = await superDb.passwordResetToken.findMany();
    expect(stored).toHaveLength(1);
    expect(stored[0].tokenHash).not.toBe(token);

    const confirm = (t: string) =>
      request(app.getHttpServer()).post('/api/auth/password-reset/confirm').set('X-Forwarded-For', '198.51.100.42').send({ token: t, newPassword: 'A-new-live-passphrase-2026' });
    expect((await confirm('0'.repeat(64))).status).toBe(400);
    const done = await confirm(token);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect((await confirm(token)).status).toBe(400);

    expect(await superDb.session.count({ where: { user: { email: 'alex@researcher.test' } } })).toBe(0);
    expect((await request(app.getHttpServer()).get('/api/auth/me').set('Authorization', bearer)).status).toBe(401);
    const login = (password: string) =>
      request(app.getHttpServer()).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.43').send({ email: 'alex@researcher.test', password });
    expect((await login(PASSWORD)).status).toBe(401);
    expect((await login('A-new-live-passphrase-2026')).status).toBe(200);
  });
});
