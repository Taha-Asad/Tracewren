/**
 * Onboarding suite (run by test/live-pg/run-live-pg.sh, never on its own).
 * Split from runtime-role.e2e-spec.ts to keep each file under the 1,000-line ceiling.
 * The Nest app connects as `bbt_live_app`, a LOGIN member of bbt_app_runtime
 * (NOSUPERUSER, NOBYPASSRLS), so FORCE RLS is in effect exactly as in production.
 * Fixtures are written through a separate superuser client.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import * as argon2 from 'argon2';
import * as openpgp from 'openpgp';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../../src/app.module.js';
import { generateTotpCode } from '../../src/auth/totp.util.js';
import { encryptTotpSecret } from '../../src/auth/totp-encryption.js';
import { sessionFor, v6Pair } from '../setup/live-app.js';

const APP_URL = process.env.LIVE_PG_APP_URL || '';
const SUPER_URL = process.env.LIVE_PG_SUPER_URL || '';
const PASSWORD = 'RuntimeRolePassword123!';

function assertLocal(url: string, name: string): void {
  if (!url) throw new Error(`${name} must be set (run via test/live-pg/run-live-pg.sh).`);
  const host = new URL(url).hostname;
  if (!['127.0.0.1', 'localhost'].includes(host)) {
    throw new Error(`Refusing to run against non-local host ${host}`);
  }
}

describe('Live onboarding under bbt_app_runtime (FORCE RLS)', () => {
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

  it('BYP-005: completes Step-2 TOTP enrollment (monotonic counter, no re-enrollment) and Step-7 onboarding without re-sending expired Step-2 code under bbt_app_runtime', async () => {
    const onboardingOrgId = '00000000-0000-4000-8000-0000000000d5';
    const onboardingUserId = '00000000-0000-4000-8000-0000000000d6';
    await superDb.organization.create({
      data: { id: onboardingOrgId, name: 'BYP005 Org', slug: 'byp005-org' },
    });
    await superDb.user.create({
      data: {
        id: onboardingUserId,
        email: 'byp005-owner@tenant.test',
        passwordHash: await argon2.hash(PASSWORD, { type: argon2.argon2id }),
        mfaEnabled: false,
      },
    });
    await superDb.userMembership.create({
      data: {
        userId: onboardingUserId,
        organizationId: onboardingOrgId,
        role: 'ORG_OWNER',
        status: 'ACTIVE',
      },
    });

    const loginRes = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.209')
      .send({ email: 'byp005-owner@tenant.test', password: PASSWORD })
      .expect(200);
    const token = loginRes.body.token as string;

    // Step 2: Enroll TOTP immediately during onboarding
    const totpSecret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
    const totpCode = generateTotpCode(totpSecret);
    const enrollRes = await request(app.getHttpServer())
      .post('/api/auth/enroll-totp')
      .set('Authorization', `Bearer ${token}`)
      .send({ totpSecret, totpCode })
      .expect(200);
    expect(enrollRes.body).toMatchObject({ enrolled: true, mfaEnabled: true });

    // Replaying Step-2 enrollment once mfaEnabled is true must fail (409)
    await request(app.getHttpServer())
      .post('/api/auth/enroll-totp')
      .set('Authorization', `Bearer ${token}`)
      .send({ totpSecret, totpCode })
      .expect(409);

    // Step 7: Complete onboarding WITHOUT re-sending the stale Step-2 TOTP code (simulating >90s elapsed across Steps 3-6)
    const recoveryKp = await openpgp.generateKey({
      type: 'curve25519',
      userIDs: [{ name: 'BYP005 Recovery', email: 'byp005-owner@tenant.test' }],
      config: { v6Keys: true },
    });
    const completeRes = await request(app.getHttpServer())
      .post('/api/auth/complete-onboarding')
      .set('Authorization', `Bearer ${token}`)
      .send({
        organizationId: onboardingOrgId,
        programName: 'BYP005 Core Program',
        programSlug: 'byp005-core',
        recoveryPublicKey: recoveryKp.publicKey,
        policyMarkdown: '# Safe Harbor\nScope: byp005.test',
      })
      .expect(200);
    expect(completeRes.body.success).toBe(true);

    const persistedOrg = await superDb.organization.findUniqueOrThrow({ where: { id: onboardingOrgId } });
    expect(persistedOrg.onboardingCompletedAt).not.toBeNull();
    const persistedUser = await superDb.user.findUniqueOrThrow({ where: { id: onboardingUserId } });
    expect(persistedUser.mfaEnabled).toBe(true);
    expect(persistedUser.lastTotpCounter).not.toBeNull();
  });

  /** An organization that has proven `domain`, its program, and an admin signed in without a fresh authenticator check. */
  async function orgWithProvenDomain(slug: string, domain: string) {
    const org = await superDb.organization.create({ data: { name: slug, slug, domain, domainVerified: true } });
    const admin = await superDb.user.create({ data: { email: `admin@${slug}.test` } });
    await superDb.userMembership.create({ data: { userId: admin.id, organizationId: org.id, role: 'ORG_ADMIN', status: 'ACTIVE' } });
    await superDb.program.create({
      data: { organizationId: org.id, name: slug, slug, visibility: 'PUBLIC', recipientSetVersion: 1, recoveryPublicKey: 'PENDING_BROWSER_KEY_GENERATION', policyMarkdown: 'x' },
    });
    const token = await sessionFor(superDb, admin.id, false);
    const complete = (body: object) =>
      request(app.getHttpServer()).post('/api/auth/complete-onboarding').set('Authorization', `Bearer ${token}`).send({ organizationId: org.id, ...body });
    const saved = async () => ({
      org: await superDb.organization.findUniqueOrThrow({ where: { id: org.id } }),
      program: await superDb.program.findFirstOrThrow({ where: { organizationId: org.id } }),
    });
    return { complete, saved };
  }

  it('does not carry the proof of one domain over to another domain', async () => {
    const swapped = await orgWithProvenDomain('domain-swap', 'proven-a.example');
    const res = await swapped.complete({ domain: 'Victim-Bank.example' }).expect(200);
    expect(res.body.organization).toMatchObject({ domain: 'victim-bank.example', domainVerified: false });
    expect((await swapped.saved()).org).toMatchObject({ domain: 'victim-bank.example', domainVerified: false });

    const kept = await orgWithProvenDomain('domain-kept', 'proven-b.example');
    await kept.complete({ domain: ' Proven-B.example ' }).expect(200);
    expect((await kept.saved()).org).toMatchObject({ domain: 'proven-b.example', domainVerified: true });
  });

  it('sets the recovery key once; a finished setup cannot be run again to replace it or the domain', async () => {
    const [first, other] = [await v6Pair('First recovery'), await v6Pair('Other recovery')];
    const { complete, saved } = await orgWithProvenDomain('setup-once', 'proven-c.example');
    await complete({ domain: 'proven-c.example', recoveryPublicKey: first.armor }).expect(200);
    const before = await saved();
    expect(before.program.recoveryPublicKey).toBe(first.armor.trim());

    await complete({ domain: 'victim-c.example', recoveryPublicKey: other.armor, programName: 'Changed' }).expect(409);
    expect(await saved()).toEqual(before);
  });

  it('locks authenticator guessing for the person, across sessions, and a right code clears the count', async () => {
    const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
    const enrolled = (email: string) => superDb.user.create({ data: { email, mfaEnabled: true, totpSecretCipher: encryptTotpSecret(secret) } });
    const tryCode = (token: string, totpCode: string) =>
      request(app.getHttpServer()).post('/api/auth/mfa/step-up').set('Authorization', `Bearer ${token}`).send({ totpCode });
    const wrong = () => (generateTotpCode(secret) === '000000' ? '111111' : '000000');

    const guessed = await enrolled('guessed@stepup.test');
    const [one, two] = [await sessionFor(superDb, guessed.id, false), await sessionFor(superDb, guessed.id, false)];
    const answers = await Promise.all(Array.from({ length: 12 }, () => tryCode(one, wrong())));
    expect(answers.filter((r) => r.status === 401)).toHaveLength(5);
    expect(answers.filter((r) => r.status === 429)).toHaveLength(7);
    await tryCode(two, generateTotpCode(secret)).expect(429);
    expect(await superDb.session.count({ where: { userId: guessed.id, mfaVerifiedAt: { not: null } } })).toBe(0);

    const clumsy = await enrolled('clumsy@stepup.test');
    const token = await sessionFor(superDb, clumsy.id, false);
    for (let i = 0; i < 4; i++) await tryCode(token, wrong()).expect(401);
    await tryCode(token, generateTotpCode(secret)).expect(200);
    for (let i = 0; i < 5; i++) await tryCode(token, wrong()).expect(401);
    await tryCode(token, wrong()).expect(429);
  });

  it('lets only one of two simultaneous completions through', async () => {
    const keys = [await v6Pair('Race one'), await v6Pair('Race two')];
    const { complete, saved } = await orgWithProvenDomain('setup-race', 'proven-d.example');
    const results = await Promise.all(keys.map((k) => complete({ recoveryPublicKey: k.armor })));
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    const winner = keys[results.findIndex((r) => r.status === 200)];
    expect((await saved()).program.recoveryPublicKey).toBe(winner.armor.trim());
  });
});
