import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import request from 'supertest';
import * as argon2 from 'argon2';
import { PrismaService } from '../src/database/prisma.service.js';
import { AuthModule } from '../src/auth/auth.module.js';
import { AuthService } from '../src/auth/auth.service.js';
import { encryptTotpSecret } from '../src/auth/totp-encryption.js';
import { computeTotpAtCounter, decodeBase32, generateTotpCode } from '../src/auth/totp.util.js';

const DISPOSABLE_URL = process.env.BYP002_DISPOSABLE_DATABASE_URL || '';

function assertLocalDisposableUrl(url: string): void {
  if (!url) {
    throw new Error(
      'BYP002_DISPOSABLE_DATABASE_URL must be set to a disposable local PostgreSQL database.',
    );
  }
  const parsed = new URL(url);
  if (!['localhost', '127.0.0.1'].includes(parsed.hostname)) {
    throw new Error(
      `Refusing to run disposable PostgreSQL integration test against non-local host: ${parsed.hostname}`,
    );
  }
}

describe('BYP-002 FR-1.3d Disposable PostgreSQL Integration & Concurrency', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let authService: AuthService;

  const migrationPath = resolve(
    process.cwd(),
    'prisma/migrations/20261204010000_auth_attempt_limits_totp_replay/migration.sql',
  );

  const hashBucket = (scope: string, value: string): string =>
    createHash('sha256').update(`login:${scope}:${value}`).digest('hex');

  beforeAll(async () => {
    assertLocalDisposableUrl(DISPOSABLE_URL);
    process.env.DATABASE_URL = DISPOSABLE_URL;
    process.env.DIRECT_DATABASE_URL = DISPOSABLE_URL;
    process.env.TOTP_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');

    const moduleRef = await Test.createTestingModule({
      imports: [AuthModule],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.set('trust proxy', 1);
    app.setGlobalPrefix('api');
    await app.init();

    prisma = moduleRef.get(PrismaService);
    authService = moduleRef.get(AuthService);

    // Ensure the additive migration is applied before beforeEach cleanup runs
    const migrationSql = readFileSync(migrationPath, 'utf8');
    for (const stmt of migrationSql
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)) {
      await prisma.$executeRawUnsafe(stmt);
    }
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(`DELETE FROM bbt_core.auth_login_attempt_buckets`);
    await prisma.session.deleteMany();
    await prisma.userMembership.deleteMany();
    await prisma.program.deleteMany();
    await prisma.organization.deleteMany();
    await prisma.user.deleteMany();
  });

  it('applies the additive migration idempotently twice on a pre-migration schema', async () => {
    const migrationSql = readFileSync(migrationPath, 'utf8');
    const statements = migrationSql
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    // Simulate pre-migration state cleanly on the disposable database
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS bbt_core.auth_login_attempt_buckets`);
    await prisma.$executeRawUnsafe(`ALTER TABLE bbt_core.users DROP COLUMN IF EXISTS last_totp_counter`);

    // Apply migration twice to prove IF NOT EXISTS idempotency
    for (let run = 0; run < 2; run += 1) {
      for (const stmt of statements) {
        await prisma.$executeRawUnsafe(stmt);
      }
    }

    const columns = await prisma.$queryRawUnsafe<Array<{ column_name: string; data_type: string }>>(
      `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'bbt_core' AND table_name = 'users' AND column_name = 'last_totp_counter'`,
    );
    expect(columns).toEqual([{ column_name: 'last_totp_counter', data_type: 'integer' }]);

    const indexes = await prisma.$queryRawUnsafe<Array<{ indexname: string }>>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'bbt_core' AND tablename = 'auth_login_attempt_buckets'`,
    );
    const indexNames = indexes.map((r) => r.indexname);
    expect(indexNames).toContain('auth_login_attempt_buckets_updated_at_idx');
  });

  it('enforces 5-attempt account lockout (429 + Retry-After even on valid credentials), hides raw PII, and resets after 15 minutes', async () => {
    const email = 'victim@acme.com';
    const ip = '198.51.100.10';
    const password = 'ValidPassword123!';
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });

    await prisma.user.create({
      data: { email, passwordHash, mfaEnabled: false, fullName: 'Victim User' },
    });

    // 5 failed attempts return 401
    for (let i = 1; i <= 5; i += 1) {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ email, password: 'WrongPassword!' });
      expect(res.status).toBe(401);
    }

    // 6th attempt (wrong password) is blocked with 429 + Retry-After
    const blockedWrong = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ email, password: 'WrongPassword!' });
    expect(blockedWrong.status).toBe(429);
    expect(Number(blockedWrong.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(Number(blockedWrong.headers['retry-after'])).toBeLessThanOrEqual(900);

    // 7th attempt with VALID password is STILL blocked with 429 during the active window
    const blockedValid = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ email, password });
    expect(blockedValid.status).toBe(429);
    expect(Number(blockedValid.headers['retry-after'])).toBeGreaterThanOrEqual(1);

    // Verify no raw email or IP is stored in the limiter table
    const buckets = await prisma.$queryRawUnsafe<Array<{ key_hash: string; attempt_count: number }>>(
      `SELECT key_hash, attempt_count FROM bbt_core.auth_login_attempt_buckets`,
    );
    expect(buckets).toHaveLength(2);
    for (const row of buckets) {
      expect(row.key_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.key_hash).not.toContain(email);
      expect(row.key_hash).not.toContain(ip);
    }

    // Simulate 15-minute fixed window expiry
    const accountHash = hashBucket('account', email);
    await prisma.$executeRawUnsafe(
      `UPDATE bbt_core.auth_login_attempt_buckets SET window_started_at = now() - interval '16 minutes' WHERE key_hash = $1`,
      accountHash,
    );

    // First failed attempt in the new window resets count to 1 and returns 401
    const afterResetFail = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ email, password: 'WrongPassword!' });
    expect(afterResetFail.status).toBe(401);

    const resetRow = await prisma.$queryRawUnsafe<Array<{ attempt_count: number }>>(
      `SELECT attempt_count FROM bbt_core.auth_login_attempt_buckets WHERE key_hash = $1`,
      accountHash,
    );
    expect(resetRow[0]?.attempt_count).toBe(1);

    // Valid login succeeds and clears only the account bucket
    const okLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ email, password });
    expect(okLogin.status).toBe(200);
    expect(okLogin.body.success).toBe(true);

    const remainingAccount = await prisma.$queryRawUnsafe<Array<{ key_hash: string }>>(
      `SELECT key_hash FROM bbt_core.auth_login_attempt_buckets WHERE key_hash = $1`,
      accountHash,
    );
    expect(remainingAccount).toHaveLength(0);
  });

  it('enforces cross-account 20-attempt IP limit and preserves the IP bucket after a successful login', async () => {
    const sharedIp = '203.0.113.77';
    const attackerEmail = 'attacker@acme.com';
    const attackerPassword = 'AttackerPassword123!';
    const victimEmail = 'fresh-victim@acme.com';
    const victimPassword = 'VictimPassword123!';

    await prisma.user.create({
      data: {
        email: attackerEmail,
        passwordHash: await argon2.hash(attackerPassword, { type: argon2.argon2id }),
        mfaEnabled: false,
      },
    });
    await prisma.user.create({
      data: {
        email: victimEmail,
        passwordHash: await argon2.hash(victimPassword, { type: argon2.argon2id }),
        mfaEnabled: false,
      },
    });

    // 19 failed attempts spread across distinct emails from the same IP
    for (let i = 1; i <= 19; i += 1) {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', sharedIp)
        .send({ email: `target-${i}@acme.com`, password: 'WrongPassword!' });
      expect(res.status).toBe(401);
    }

    // Attacker logs into their own account from the same IP: must NOT reset the IP bucket
    const attackerLogin = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', sharedIp)
      .send({ email: attackerEmail, password: attackerPassword });
    expect(attackerLogin.status).toBe(200);

    const ipHash = hashBucket('ip', sharedIp);
    const ipRowAfterSuccess = await prisma.$queryRawUnsafe<Array<{ attempt_count: number }>>(
      `SELECT attempt_count FROM bbt_core.auth_login_attempt_buckets WHERE key_hash = $1`,
      ipHash,
    );
    expect(ipRowAfterSuccess[0]?.attempt_count).toBe(19);

    // 20th failed attempt returns 401 (reaches IP cap 20)
    const twentieth = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', sharedIp)
      .send({ email: 'target-20@acme.com', password: 'WrongPassword!' });
    expect(twentieth.status).toBe(401);

    // 21st attempt from the same IP (even valid credentials for a different user) returns 429
    const twentyFirst = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', sharedIp)
      .send({ email: victimEmail, password: victimPassword });
    expect(twentyFirst.status).toBe(429);
    expect(Number(twentyFirst.headers['retry-after'])).toBeGreaterThanOrEqual(1);

    // A blocked address cannot lock an account: 6 more tries leave no count against the victim.
    for (let i = 0; i < 6; i += 1) {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .set('X-Forwarded-For', sharedIp)
        .send({ email: victimEmail, password: 'WrongPassword!' });
      expect(res.status).toBe(429);
    }
    const victimElsewhere = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', '203.0.113.78')
      .send({ email: victimEmail, password: victimPassword });
    expect(victimElsewhere.status).toBe(200);
  });

  it('does not charge the address for retries on a locked account, or anyone for the MFA prompt', async () => {
    const ip = '203.0.113.90';
    const password = 'PromptPassword123!';
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    await prisma.user.create({ data: { email: 'locked@acme.com', passwordHash } });
    await prisma.user.create({
      data: { email: 'prompt@acme.com', passwordHash, mfaEnabled: true, totpSecretCipher: encryptTotpSecret('JBSWY3DPEHPK3PXP') },
    });
    const login = (email: string, pw: string) =>
      request(app.getHttpServer()).post('/api/auth/login').set('X-Forwarded-For', ip).send({ email, password: pw });
    const count = async (scope: string, value: string) =>
      (await prisma.$queryRawUnsafe<Array<{ attempt_count: number }>>(
        `SELECT attempt_count FROM bbt_core.auth_login_attempt_buckets WHERE key_hash = $1`,
        hashBucket(scope, value),
      ))[0]?.attempt_count;

    for (let i = 0; i < 5; i += 1) expect((await login('locked@acme.com', 'WrongPassword!')).status).toBe(401);
    for (let i = 0; i < 4; i += 1) expect((await login('locked@acme.com', password)).status).toBe(429);
    expect(await count('ip', ip)).toBe(5);

    for (let i = 0; i < 7; i += 1) expect((await login('prompt@acme.com', password)).body.mfaRequired).toBe(true);
    expect(await count('account', 'prompt@acme.com')).toBe(0);
    expect(await count('ip', ip)).toBe(5);
  });

  it('atomically serializes concurrent failed login attempts without losing increments', async () => {
    const email = 'race-user@acme.com';
    const ip = '198.51.100.88';
    await prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash('RacePassword123!', { type: argon2.argon2id }),
        mfaEnabled: false,
      },
    });

    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        request(app.getHttpServer())
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email, password: 'WrongPassword!' }),
      ),
    );

    const status401 = responses.filter((r) => r.status === 401);
    const status429 = responses.filter((r) => r.status === 429);
    expect(status401.length + status429.length).toBe(8);
    // Exactly 5 guesses reach the password check, however many arrive at once.
    expect(status401.length).toBe(5);
    expect(status429.length).toBe(3);
    for (const blocked of status429) {
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    }

    const accountHash = hashBucket('account', email);
    const row = await prisma.$queryRawUnsafe<Array<{ attempt_count: number }>>(
      `SELECT attempt_count FROM bbt_core.auth_login_attempt_buckets WHERE key_hash = $1`,
      accountHash,
    );
    expect(row[0]?.attempt_count).toBeGreaterThanOrEqual(5);
  });

  it('allows strictly one winner under concurrent duplicate TOTP submissions, blocks older/same replays, and refuses re-enrollment once MFA is enabled', async () => {
    const email = 'mfa-race@acme.com';
    const ip = '198.51.100.99';
    const password = 'MfaRacePassword123!';
    const secret = 'JBSWY3DPEHPK3PXP';
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        mfaEnabled: true,
        totpSecretCipher: encryptTotpSecret(secret),
        lastTotpCounter: null,
      },
    });
    const org = await prisma.organization.create({
      data: { name: 'MFA Race Org', slug: 'mfa-race-org' },
    });
    await prisma.userMembership.create({
      data: { userId: user.id, organizationId: org.id, role: 'ORG_OWNER', status: 'ACTIVE' },
    });

    const nowMs = Date.now();
    const currentCounter = Math.floor(nowMs / 1000 / 30);
    const key = decodeBase32(secret)!;
    const validCode = computeTotpAtCounter(key, currentCounter);
    const olderCode = computeTotpAtCounter(key, currentCounter - 1);

    // 6 concurrent submissions with the exact same valid TOTP code
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        request(app.getHttpServer())
          .post('/api/auth/login')
          .set('X-Forwarded-For', ip)
          .send({ email, password, totpCode: validCode }),
      ),
    );

    const successes = results.filter((r) => r.status === 200);
    const rejections = results.filter((r) => r.status === 401 || r.status === 429);
    expect(successes).toHaveLength(1);
    expect(rejections).toHaveLength(5);

    // Verify last_totp_counter persisted in PostgreSQL
    const afterConsume = await prisma.user.findUnique({ where: { id: user.id } });
    expect(afterConsume?.lastTotpCounter).toBe(currentCounter);

    // Clear account bucket so we test pure replay rejection (not 429) for older counter
    await prisma.$executeRawUnsafe(
      `DELETE FROM bbt_core.auth_login_attempt_buckets WHERE key_hash = $1`,
      hashBucket('account', email),
    );

    // Sequential replay of same code and older (-1 step) code must be rejected
    const replaySame = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ email, password, totpCode: validCode });
    expect(replaySame.status).toBe(401);

    const replayOlder = await request(app.getHttpServer())
      .post('/api/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ email, password, totpCode: olderCode });
    expect(replayOlder.status).toBe(401);

    // Re-enrollment is forbidden once MFA is enabled (Taha decision, brain memory #26):
    // a stolen session must not be able to swap in an attacker-controlled TOTP secret.
    const secretBefore = afterConsume?.totpSecretCipher;
    const newSecret = 'MFRGGZDFMZTWQ2LK';
    await expect(
      authService.completeOnboarding(user.id, {
        organizationId: org.id,
        totpSecret: newSecret,
        totpCode: generateTotpCode(newSecret),
      }),
    ).rejects.toMatchObject({ status: 409 });

    const afterRejectedReenroll = await prisma.user.findUnique({ where: { id: user.id } });
    expect(afterRejectedReenroll?.totpSecretCipher).toBe(secretBefore);
    expect(afterRejectedReenroll?.lastTotpCounter).toBe(currentCounter);
  });
});
