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
});
