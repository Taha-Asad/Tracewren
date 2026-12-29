/**
 * Live FR-8.4 quotas (SRS Section 2.6) under FORCE RLS. Run by test/live-pg/run-live-pg.sh.
 * Writes go through `bbt_live_app` (bbt_app_runtime) in a tenant context, so the trigger runs exactly as it
 * does for the API; counters are set and read through the superuser connection.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import * as argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../../src/app.module.js';
import { runResearcherResponseOrPause } from '../../src/database/capacity-pause.js';

const APP_URL = process.env.LIVE_PG_APP_URL || '';
const SUPER_URL = process.env.LIVE_PG_SUPER_URL || '';

function assertLocal(url: string, name: string): void {
  if (!url) throw new Error(`${name} must be set (run via test/live-pg/run-live-pg.sh).`);
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing non-local database host');
}

const ORG = '00000000-0000-4000-8000-f0f0f0000001';
const PROGRAM = '00000000-0000-4000-8000-f0f0f0000002';
const REPORT = '00000000-0000-4000-8000-f0f0f0000003';
const ADMIN = '00000000-0000-4000-8000-f0f0f0000004';
const PASSWORD = 'Quota-live-passphrase-2026!';
const MiB = 1_048_576n;
const ARMOR = '-----BEGIN PGP MESSAGE-----\nx\n-----END PGP MESSAGE-----';

describe('Live FR-8.4 tenant and cluster quotas (runtime role, FORCE RLS)', () => {
  let superDb: PrismaClient;
  let runtimeDb: PrismaClient;
  let app: NestExpressApplication;
  let token: string;
  let seq = 0;

  const usage = () =>
    superDb.organization.findUniqueOrThrow({
      where: { id: ORG },
      select: { dbIntakeBytesUsed: true, dbReserveBytesUsed: true, r2UsedBytes: true, dbIntakeQuotaBytes: true, dbReserveQuotaBytes: true },
    });
  const setUsage = (data: { dbIntakeBytesUsed?: bigint; dbReserveBytesUsed?: bigint; r2UsedBytes?: bigint }) =>
    superDb.organization.update({ where: { id: ORG }, data });

  /** Runs writes as the runtime role in the tenant's context, optionally with extra transaction-local settings. */
  function asTenant<T>(fn: (tx: any) => Promise<T>, settings: Record<string, string> = {}): Promise<T> {
    return runtimeDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_catalog.set_config('app.current_tenant_id', ${ORG}, true)`;
      for (const [k, v] of Object.entries(settings)) await tx.$executeRaw`SELECT pg_catalog.set_config(${k}, ${v}, true)`;
      return fn(tx);
    });
  }

  const newReport = (tx: any) => {
    seq += 1;
    return tx.report.create({
      data: {
        organizationId: ORG,
        programId: PROGRAM,
        displayId: `Q-${seq}`,
        state: 'NEW',
        operationalLabel: 'INJECTION_VULNERABILITY',
        assetScope: 'q.test',
        titleCiphertext: ARMOR,
        encryptedPayload: ARMOR,
        payloadBodySha256: 'f'.repeat(64),
      },
    });
  };
  const researcherReply = (tx: any) =>
    tx.discussionMessage.create({
      data: { reportId: REPORT, lane: 'RESEARCHER_ORG', senderActorType: 'HUNTER', encryptedBody: ARMOR, bodySha256: 'b'.repeat(64) },
    });
  const internalNote = (tx: any) =>
    tx.discussionMessage.create({
      data: { reportId: REPORT, lane: 'REVIEWER_INTERNAL', senderActorType: 'DEFENDER', senderUserId: ADMIN, encryptedBody: ARMOR, bodySha256: 'b'.repeat(64) },
    });

  beforeAll(async () => {
    assertLocal(APP_URL, 'LIVE_PG_APP_URL');
    assertLocal(SUPER_URL, 'LIVE_PG_SUPER_URL');
    process.env.DATABASE_URL = APP_URL;
    process.env.DIRECT_DATABASE_URL = APP_URL;
    process.env.TOTP_ENCRYPTION_KEY ??= Buffer.alloc(32, 5).toString('base64');
    // Presigning is offline SigV4 signing; no request reaches R2 in this suite.
    process.env.R2_BUCKET = 'live-quota-bucket';
    process.env.R2_ACCESS_KEY_ID = 'live-quota-key';
    process.env.R2_SECRET_ACCESS_KEY = 'live-quota-secret';
    process.env.R2_ACCOUNT_ID = 'livequotaacct';

    superDb = new PrismaClient({ datasources: { db: { url: SUPER_URL } } });
    runtimeDb = new PrismaClient({ datasources: { db: { url: APP_URL } } });

    await superDb.organization.create({ data: { id: ORG, name: 'Quota', slug: 'quota-live', onboardingCompletedAt: new Date() } });
    await superDb.user.create({ data: { id: ADMIN, email: 'admin@quota.test', passwordHash: await argon2.hash(PASSWORD, { type: argon2.argon2id }) } });
    await superDb.userMembership.create({ data: { userId: ADMIN, organizationId: ORG, role: 'ORG_ADMIN', status: 'ACTIVE' } });
    await superDb.program.create({ data: { id: PROGRAM, organizationId: ORG, name: 'Q', slug: 'quota-live-prog', policyMarkdown: 'p', recoveryPublicKey: 'unused-in-quota-suite' } });
    await superDb.report.create({
      data: {
        id: REPORT, organizationId: ORG, programId: PROGRAM, displayId: 'Q-0', state: 'NEED_MORE_INFO',
        operationalLabel: 'INJECTION_VULNERABILITY', assetScope: 'q.test', titleCiphertext: ARMOR, encryptedPayload: ARMOR,
        payloadBodySha256: 'f'.repeat(64),
      },
    });

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
    app.set('trust proxy', 1);
    app.setGlobalPrefix('api');
    await app.init();
    const login = await request(app.getHttpServer()).post('/api/auth/login').set('X-Forwarded-For', '198.51.100.240').send({ email: 'admin@quota.test', password: PASSWORD });
    expect(login.status).toBe(200);
    token = login.body.token;
  });

  afterAll(async () => {
    await app?.close();
    await runtimeDb?.$disconnect();
    await superDb?.$disconnect();
  });

  it('charges intake and reserve bytes per bucket and credits them back on delete', async () => {
    await setUsage({ dbIntakeBytesUsed: 0n, dbReserveBytesUsed: 0n });
    const created = (await asTenant((tx) => newReport(tx))) as { id: string };
    const afterReport = await usage();
    expect(afterReport.dbIntakeBytesUsed).toBeGreaterThan(100n);
    expect(afterReport.dbReserveBytesUsed).toBe(0n);

    await asTenant((tx) => internalNote(tx));
    const afterNote = await usage();
    expect(afterNote.dbReserveBytesUsed).toBeGreaterThan(50n);
    expect(afterNote.dbIntakeBytesUsed).toBe(afterReport.dbIntakeBytesUsed);

    await asTenant((tx) => tx.report.delete({ where: { id: created.id } }));
    expect((await usage()).dbIntakeBytesUsed).toBe(0n);
  });

  it('caps new intake at 95% while researcher replies may use the final 5%, then refuses at 100%', async () => {
    const { dbIntakeQuotaBytes } = await usage();
    await setUsage({ dbIntakeBytesUsed: (dbIntakeQuotaBytes * 95n) / 100n - 10n, dbReserveBytesUsed: 0n });
    await expect(asTenant((tx) => newReport(tx))).rejects.toThrow(/NEW_REPORT_INTAKE_QUOTA_EXCEEDED/);
    await expect(asTenant((tx) => researcherReply(tx))).resolves.toBeTruthy();

    await setUsage({ dbIntakeBytesUsed: dbIntakeQuotaBytes - 10n });
    await expect(asTenant((tx) => researcherReply(tx))).rejects.toThrow(/TENANT_INTAKE_QUOTA_EXCEEDED/);
  });

  it('keeps the last 300 KiB of the security reserve for Priority-0 writes and locks the tenant at 100%', async () => {
    const { dbReserveQuotaBytes } = await usage();
    await setUsage({ dbIntakeBytesUsed: 0n, dbReserveBytesUsed: dbReserveQuotaBytes - 307_200n - 10n });
    await expect(asTenant((tx) => internalNote(tx))).rejects.toThrow(/SECURITY_RESERVE_PRIORITY0_ONLY/);
    await expect(asTenant((tx) => internalNote(tx), { 'app.quota_priority0': 'ON' })).resolves.toBeTruthy();

    await setUsage({ dbReserveBytesUsed: dbReserveQuotaBytes });
    await expect(asTenant((tx) => internalNote(tx), { 'app.quota_priority0': 'ON' })).rejects.toThrow(/TENANT_SECURITY_RESERVE_EXHAUSTED/);
    // READ_ONLY_CAPACITY_LOCK applies to intake writes too.
    await expect(asTenant((tx) => researcherReply(tx))).rejects.toThrow(/TENANT_SECURITY_RESERVE_EXHAUSTED/);

    // Only the pause metadata update is exempt, and only when nothing else changes.
    await expect(
      asTenant((tx) => tx.report.update({ where: { id: REPORT }, data: { capacityDeadlinePaused: true, capacityPausedAt: new Date() } }), {
        'app.quota_exempt_reason': 'CAPACITY_DEADLINE_PAUSE',
      }),
    ).resolves.toMatchObject({ capacityDeadlinePaused: true });
    await expect(
      asTenant((tx) => tx.report.update({ where: { id: REPORT }, data: { assetScope: 'q.test/much-longer-scope-than-before' } }), {
        'app.quota_exempt_reason': 'CAPACITY_DEADLINE_PAUSE',
      }),
    ).rejects.toThrow(/TENANT_SECURITY_RESERVE_EXHAUSTED/);
    await setUsage({ dbReserveBytesUsed: 0n });
  });

  it('charges R2 bytes on presign and returns the SRS 413 codes over HTTP for tenant, cluster and intake limits', async () => {
    const reserve = (bytes: number) =>
      request(app.getHttpServer())
        .post(`/api/v1/reports/${REPORT}/attachments/reserve`)
        .set('Authorization', `Bearer ${token}`)
        .set('x-organization-id', ORG)
        .send({ exactCiphertextBytes: bytes, ciphertextSha256: 'c'.repeat(64) });

    // Adding attachments needs a recipient binding on the report (audit #118 F1).
    await superDb.reportRecipient.create({
      data: { reportId: REPORT, userId: ADMIN, keyFingerprint: 'e'.repeat(64), recipientLane: 'CLASS_C', wrappedSessionKey: 'PKESK_EMBEDDED_IN_MESSAGE' },
    });
    await setUsage({ dbIntakeBytesUsed: 0n, dbReserveBytesUsed: 0n, r2UsedBytes: 0n });
    const clusterBefore = (await superDb.clusterStorageState.findUniqueOrThrow({ where: { singletonId: 1 } })).totalR2AllocatedBytes;
    const ok = await reserve(4096);
    expect(ok.status).toBe(201);
    expect((await usage()).r2UsedBytes).toBe(4096n);
    expect((await superDb.clusterStorageState.findUniqueOrThrow({ where: { singletonId: 1 } })).totalR2AllocatedBytes).toBe(clusterBefore + 4096n);

    await setUsage({ r2UsedBytes: 1024n * MiB - 100n });
    const tenantFull = await reserve(4096);
    expect(tenantFull.status).toBe(413);
    expect(tenantFull.body.error_code).toBe('TENANT_R2_QUOTA_EXCEEDED');
    expect((await usage()).r2UsedBytes).toBe(1024n * MiB - 100n); // nothing charged on refusal

    await setUsage({ r2UsedBytes: 0n });
    await superDb.clusterStorageState.update({ where: { singletonId: 1 }, data: { totalR2AllocatedBytes: 10_200_547_328n - 100n } });
    const clusterFull = await reserve(4096);
    expect(clusterFull.status).toBe(413);
    expect(clusterFull.body.error_code).toBe('CLUSTER_R2_CAPACITY_EXCEEDED');
    expect((await usage()).r2UsedBytes).toBe(0n); // tenant charge rolled back with the cluster refusal
    await superDb.clusterStorageState.update({ where: { singletonId: 1 }, data: { totalR2AllocatedBytes: clusterBefore } });

    const { dbIntakeQuotaBytes } = await usage();
    await setUsage({ dbIntakeBytesUsed: (dbIntakeQuotaBytes * 95n) / 100n - 10n });
    const intakeFull = await reserve(4096);
    expect(intakeFull.status).toBe(413);
    expect(intakeFull.body.error_code).toBe('NEW_REPORT_INTAKE_QUOTA_EXCEEDED');
    expect((await usage()).r2UsedBytes).toBe(0n);
    await setUsage({ dbIntakeBytesUsed: 0n });
  });

  it('pauses the deadline instead of losing it when a waiting researcher is over quota, then the cron resumes it', async () => {
    const due = new Date(Date.now() + 2 * 3_600_000); // 2 hours left on the clarification clock
    await superDb.report.update({ where: { id: REPORT }, data: { state: 'NEED_MORE_INFO', infoTimeoutDue: due, capacityDeadlinePaused: false, capacityPausedAt: null } });
    const { dbIntakeQuotaBytes } = await usage();
    await setUsage({ dbIntakeBytesUsed: dbIntakeQuotaBytes - 10n, dbReserveBytesUsed: 0n });
    const repliesBefore = await superDb.discussionMessage.count({ where: { reportId: REPORT } });

    const outcome = await asTenant((tx) =>
      runResearcherResponseOrPause(tx, { organizationId: ORG, reportId: REPORT, reportState: 'NEED_MORE_INFO' }, () => researcherReply(tx)),
    );
    expect(outcome).toEqual({ paused: true, code: 'TENANT_INTAKE_QUOTA_EXCEEDED' });
    const paused = await superDb.report.findUniqueOrThrow({ where: { id: REPORT } });
    expect(paused.capacityDeadlinePaused).toBe(true); // committed with the outer transaction
    expect(paused.capacityPausedAt).not.toBeNull();
    expect(await superDb.discussionMessage.count({ where: { reportId: REPORT } })).toBe(repliesBefore); // reply rolled back

    // A report not waiting on the researcher is refused normally, without a pause.
    await expect(
      asTenant((tx) => runResearcherResponseOrPause(tx, { organizationId: ORG, reportId: REPORT, reportState: 'TRIAGING' }, () => researcherReply(tx))),
    ).rejects.toThrow(/TENANT_INTAKE_QUOTA_EXCEEDED/);

    // Still full: the cron leaves it paused. Below 95%: it resumes with at least 7 days on the clock.
    const resume = () =>
      runtimeDb.$queryRaw<Array<{ n: number }>>`SELECT bbt_core.fn_cron_resume_capacity_pauses(now(), 200) AS n`;
    await resume();
    expect((await superDb.report.findUniqueOrThrow({ where: { id: REPORT } })).capacityDeadlinePaused).toBe(true);
    // Audit #117 F1: the tenant has room when the job picks its candidates, but a concurrent write holding the
    // organization lock pushes it back over 95% before the job gets the lock. The job must decide on the
    // locked values and leave the report paused.
    await setUsage({ dbIntakeBytesUsed: 0n });
    let racedResume: Promise<Array<{ n: number }>> | null = null;
    await superDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM bbt_core.organizations WHERE id = ${ORG}::uuid FOR UPDATE`;
      racedResume = resume();
      await new Promise((r) => setTimeout(r, 400)); // the job has chosen the report and is waiting on the lock
      await tx.$executeRaw`UPDATE bbt_core.organizations SET db_intake_bytes_used = db_intake_quota_bytes WHERE id = ${ORG}::uuid`;
    });
    expect(Number((await racedResume!)[0].n)).toBe(0);
    expect((await superDb.report.findUniqueOrThrow({ where: { id: REPORT } })).capacityDeadlinePaused).toBe(true);

    await setUsage({ dbIntakeBytesUsed: 0n });
    expect(Number((await resume())[0].n)).toBeGreaterThanOrEqual(1);
    const resumed = await superDb.report.findUniqueOrThrow({ where: { id: REPORT } });
    expect(resumed.capacityDeadlinePaused).toBe(false);
    expect(resumed.capacityPausedAt).toBeNull();
    expect(resumed.infoTimeoutDue!.getTime()).toBeGreaterThanOrEqual(Date.now() + 7 * 86_400_000 - 60_000);
  });

  it('audit #117 F2: the quota trigger function cannot resolve names through pg_temp first', async () => {
    const rows = await superDb.$queryRaw<Array<{ cfg: string[] }>>`
      SELECT proconfig AS cfg FROM pg_proc WHERE oid = 'bbt_core.fn_enforce_tenant_db_quota()'::regprocedure`;
    expect(rows[0].cfg).toContain('search_path=pg_catalog, bbt_core, pg_temp');
  });

  it('reports usage warnings, serves health, and lets only an MFA-verified owner grant +1 MiB emergency reserve up to +2 MiB', async () => {
    const http = () => request(app.getHttpServer());
    const { dbReserveQuotaBytes, dbIntakeQuotaBytes } = await usage();
    await setUsage({ dbIntakeBytesUsed: (dbIntakeQuotaBytes * 91n) / 100n, dbReserveBytesUsed: dbReserveQuotaBytes });

    const u = await http().get(`/api/v1/organizations/${ORG}/quota`).set('Authorization', `Bearer ${token}`);
    expect(u.status).toBe(200);
    expect(u.body.warnings).toEqual(['INTAKE_QUOTA_90_PERCENT', 'READ_ONLY_CAPACITY_LOCK']);
    // The URL organization must agree with any other scope the caller sends.
    const other = '00000000-0000-4000-8000-0000000000c1';
    expect((await http().get(`/api/v1/organizations/${other}/quota`).set('Authorization', `Bearer ${token}`)).status).toBe(403);
    expect((await http().get(`/api/v1/organizations/${ORG}/quota`).set('Authorization', `Bearer ${token}`).set('x-organization-id', other)).status).toBe(403);

    const health = await http().get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(Number(health.body.database.physicalBytes)).toBeGreaterThan(0);

    const grant = () => http().patch(`/api/v1/admin/organizations/${ORG}/quota`).set('Authorization', `Bearer ${token}`).send({});
    expect((await grant()).status).toBe(403); // ORG_ADMIN
    await superDb.userMembership.update({ where: { organizationId_userId: { organizationId: ORG, userId: ADMIN } }, data: { role: 'ORG_OWNER' } });
    const noMfa = await grant();
    expect(noMfa.status).toBe(403);
    expect(JSON.stringify(noMfa.body)).toContain('MFA_STEP_UP_REQUIRED');

    await superDb.session.updateMany({ where: { userId: ADMIN }, data: { mfaVerifiedAt: new Date() } });
    const bufferBefore = (await superDb.clusterStorageState.findUniqueOrThrow({ where: { singletonId: 1 } })).emergencyDbBufferUsedBytes;
    const first = await grant(); // works even in the read-only lock: the quota rises before its audit row
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ granted: true, emergencyReserveGrantedBytes: String(MiB), dbReserveQuotaBytes: String(dbReserveQuotaBytes + MiB) });
    expect((await grant()).status).toBe(200);
    const third = await grant();
    expect(third.status).toBe(507);
    expect(third.body.error_code).toBe('TENANT_SECURITY_RESERVE_EXHAUSTED');
    expect((await usage()).dbReserveQuotaBytes).toBe(dbReserveQuotaBytes + 2n * MiB);
    expect((await superDb.clusterStorageState.findUniqueOrThrow({ where: { singletonId: 1 } })).emergencyDbBufferUsedBytes).toBe(bufferBefore + 2n * MiB);
    expect(await superDb.auditEvent.count({ where: { organizationId: ORG, action: 'EMERGENCY_RESERVE_GRANTED' } })).toBe(2);
    await setUsage({ dbIntakeBytesUsed: 0n, dbReserveBytesUsed: 0n });
  });
});
