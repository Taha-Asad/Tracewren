/**
 * Live hourly lifecycle scheduler (FR-5.4 / Section 2.6; DEC-028) under FORCE RLS. Run by
 * test/live-pg/run-live-pg.sh, never on its own. The scheduler and its SQL entrypoints run as
 * `bbt_live_app` (member of bbt_app_runtime, NOSUPERUSER, NOBYPASSRLS); fixtures go through a
 * superuser client. The database is shared with other live suites, so assertions target this
 * file's own rows rather than global counts.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { Prisma, PrismaClient } from '@prisma/client';
import { LifecycleCronModule } from '../../src/cron/lifecycle-cron.module.js';
import { LifecycleCronService } from '../../src/cron/lifecycle-cron.service.js';

const APP_URL = process.env.LIVE_PG_APP_URL || '';
const SUPER_URL = process.env.LIVE_PG_SUPER_URL || '';

function assertLocal(url: string, name: string): void {
  if (!url) throw new Error(`${name} must be set (run via test/live-pg/run-live-pg.sh).`);
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing non-local database host');
}

const ORG = '00000000-0000-4000-8000-c0c0c0000001';
const OTHER_ORG = '00000000-0000-4000-8000-c0c0c0000002';
const PROGRAM = '00000000-0000-4000-8000-c0c0c0000003';
const HUNTER = '00000000-0000-4000-8000-c0c0c0000004';
const HOUR = 60 * 60 * 1000;
const id = (n: number) => `00000000-0000-4000-8000-c0c0c1${String(n).padStart(6, '0')}`;

type Phase1 = {
  locked: boolean;
  deadlines: Array<{ report_id: string; organization_id: string }>;
  claims: Array<{ reservation_id: string; claim_id: string; exact_ciphertext_bytes: number }>;
  has_more_backlog: boolean;
};

describe('Live lifecycle scheduler as the runtime role (FORCE RLS)', () => {
  let superDb: PrismaClient;
  let runtimeDb: PrismaClient;
  let svc: LifecycleCronService;
  let close: (() => Promise<void>) | undefined;

  const report = (n: number, data: Partial<Prisma.ReportCreateManyInput>): Prisma.ReportCreateManyInput => ({
    id: id(n),
    organizationId: ORG,
    programId: PROGRAM,
    displayId: `BBT-CRON-${n}`,
    hunterId: HUNTER,
    operationalLabel: 'INJECTION_VULNERABILITY' as const,
    assetScope: 'api.cron.test',
    titleCiphertext: '-----BEGIN PGP MESSAGE-----\nt\n-----END PGP MESSAGE-----',
    encryptedPayload: '-----BEGIN PGP MESSAGE-----\nb\n-----END PGP MESSAGE-----',
    payloadBodySha256: 'c'.repeat(64),
    ...data,
  });

  const reservation = (
    n: number,
    data: Pick<Prisma.UploadReservationCreateManyInput, 'status' | 'expiresAt' | 'claimId' | 'claimExpiresAt'>,
  ): Prisma.UploadReservationCreateManyInput => ({
    id: id(n),
    organizationId: ORG,
    r2ObjectKey: `orgs/${ORG}/cron/${n}.bin`,
    exactCiphertextBytes: BigInt(1000 * n),
    ciphertextSha256: 'd'.repeat(64),
    ...data,
  });

  async function phase1(now = new Date(), limits: [number, number, number] = [50, 10, 200]): Promise<Phase1> {
    const rows = await runtimeDb.$queryRaw<Array<{ result: Phase1 }>>`
      SELECT bbt_core.fn_cron_evaluate_overdue_deadlines(${now}::timestamptz, ${limits[0]}::int, ${limits[1]}::int, ${limits[2]}::int) AS result`;
    return rows[0].result;
  }

  async function phase3(results: Array<{ reservation_id: string; claim_id: string; deleted: boolean }>) {
    const rows = await runtimeDb.$queryRaw<Array<{ result: { deleted: number; failed: number; credited_bytes: number } }>>`
      SELECT bbt_core.fn_cron_finalize_r2_deletions(${JSON.stringify(results)}::jsonb) AS result`;
    return rows[0].result;
  }

  const usage = async () => {
    const org = await superDb.organization.findUniqueOrThrow({ where: { id: ORG }, select: { r2UsedBytes: true } });
    const cluster = await superDb.clusterStorageState.findUniqueOrThrow({ where: { singletonId: 1 } });
    return { org: Number(org.r2UsedBytes), cluster: Number(cluster.totalR2AllocatedBytes) };
  };

  beforeAll(async () => {
    assertLocal(APP_URL, 'LIVE_PG_APP_URL');
    assertLocal(SUPER_URL, 'LIVE_PG_SUPER_URL');
    process.env.DATABASE_URL = APP_URL;
    process.env.DIRECT_DATABASE_URL = APP_URL;

    superDb = new PrismaClient({ datasources: { db: { url: SUPER_URL } } });
    runtimeDb = new PrismaClient({ datasources: { db: { url: APP_URL } } });
    await superDb.clusterStorageState.upsert({
      where: { singletonId: 1 },
      create: { singletonId: 1, totalR2AllocatedBytes: BigInt(1_000_000) },
      update: { totalR2AllocatedBytes: { increment: BigInt(1_000_000) } },
    });
    await superDb.organization.createMany({
      data: [
        { id: ORG, name: 'Cron Org', slug: 'cron-org', r2UsedBytes: BigInt(1_000_000), onboardingCompletedAt: new Date() },
        { id: OTHER_ORG, name: 'Cron Other', slug: 'cron-other', onboardingCompletedAt: new Date() },
      ],
    });
    await superDb.user.create({ data: { id: HUNTER, email: 'hunter@cron.test' } });
    await superDb.program.create({
      data: { id: PROGRAM, organizationId: ORG, name: 'Cron', slug: 'cron-prog', recoveryPublicKey: 'k', policyMarkdown: 'p' },
    });

    const moduleRef = await Test.createTestingModule({ imports: [LifecycleCronModule] }).compile();
    await moduleRef.init();
    svc = moduleRef.get(LifecycleCronService);
    close = () => moduleRef.close();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await close?.();
    await runtimeDb?.$disconnect();
    await superDb?.$disconnect();
  });

  it('rejects out-of-range limits and gives a runtime session nothing for setting the cron GUC itself', async () => {
    await expect(phase1(new Date(), [50, 10, 201])).rejects.toThrow(/limits out of range/);
    await expect(phase1(new Date(), [51, 10, 200])).rejects.toThrow(/limits out of range/);

    await superDb.submissionSession.create({
      data: { id: id(1), organizationId: ORG, programId: PROGRAM, sessionToken: 'cron-guc', expiresAt: new Date(Date.now() + HOUR) },
    });
    const visible = await runtimeDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_catalog.set_config('app.definer_cron_mode', 'ON', true)`;
      return tx.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(*)::bigint AS n FROM bbt_core.submission_sessions WHERE id = ${id(1)}::uuid`;
    });
    expect(Number(visible[0].n)).toBe(0);
  });

  it('skips immediately while another worker holds advisory lock 889001', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let acquired!: () => void;
    const ready = new Promise<void>((r) => (acquired = r));
    const holder = superDb.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(889001)`;
        acquired();
        await held;
      },
      { timeout: 10_000 },
    );
    await ready;
    try {
      expect((await phase1()).locked).toBe(false);
    } finally {
      release();
      await holder;
    }
  });

  it('purges only expired sessions and nonces, lists only actionable deadlines, and claims only eligible reservations', async () => {
    const now = new Date();
    const past = new Date(now.getTime() - HOUR);
    const future = new Date(now.getTime() + HOUR);
    await superDb.submissionSession.create({
      data: { id: id(2), organizationId: ORG, programId: PROGRAM, sessionToken: 'cron-expired', expiresAt: past },
    });
    await superDb.report.createMany({
      data: [
        report(10, { state: 'NEED_MORE_INFO', infoTimeoutDue: past }),
        report(11, { state: 'NEED_MORE_INFO', infoTimeoutDue: past, capacityDeadlinePaused: true }),
        report(12, { state: 'NEED_MORE_INFO', infoTimeoutDue: future }),
        report(13, { state: 'TRIAGING', slaTriageDue: past }),
        report(14, { state: 'TRIAGING', slaTriageDue: past, slaTriageAlertedAt: past }),
      ],
    });
    await superDb.guestMutationNonce.createMany({
      data: [
        { reportId: id(10), nonce: 'n-old', actionType: 'POST_COMMENT', requestDigestSha256: 'e'.repeat(64), expiresAt: past },
        { reportId: id(10), nonce: 'n-new', actionType: 'POST_COMMENT', requestDigestSha256: 'e'.repeat(64), expiresAt: future },
      ],
    });
    await superDb.uploadReservation.createMany({
      data: [
        reservation(20, { status: 'RESERVED', expiresAt: past }),
        reservation(21, { status: 'DELETE_FAILED', expiresAt: past }),
        reservation(22, { status: 'DELETING', expiresAt: past, claimId: id(90), claimExpiresAt: past }),
        reservation(23, { status: 'DELETING', expiresAt: past, claimId: id(91), claimExpiresAt: future }),
        reservation(24, { status: 'BOUND', expiresAt: past }),
        reservation(25, { status: 'RESERVED', expiresAt: future }),
      ],
    });

    const res = await phase1(now);
    expect(res.locked).toBe(true);

    expect(await superDb.submissionSession.count({ where: { id: { in: [id(1), id(2)] } } })).toBe(1);
    const nonces = await superDb.guestMutationNonce.findMany({ where: { reportId: id(10) }, select: { nonce: true } });
    expect(nonces.map((n) => n.nonce)).toEqual(['n-new']);

    const mine = res.deadlines.filter((d) => d.organization_id === ORG).map((d) => d.report_id).sort();
    expect(mine).toEqual([id(10), id(13)]);
    // Phase 1 never changes report state: that needs a signed audit row (DEC-028).
    expect((await superDb.report.findUniqueOrThrow({ where: { id: id(10) } })).state).toBe('NEED_MORE_INFO');

    const claimed = res.claims.map((c) => c.reservation_id).filter((r) => r.startsWith('00000000-0000-4000-8000-c0c0c1'));
    expect(claimed.sort()).toEqual([id(20), id(21), id(22)]);
    const rows = await superDb.uploadReservation.findMany({ where: { id: { in: [id(20), id(21), id(22), id(23)] } }, orderBy: { id: 'asc' } });
    for (const row of rows.slice(0, 3)) {
      expect(row.status).toBe('DELETING');
      expect(row.claimExpiresAt!.getTime() - now.getTime()).toBe(2 * 60 * 1000);
    }
    expect(rows[2].claimId).not.toBe(id(90)); // a lease-expired claim gets a fresh claim id
    expect(rows[3].claimId).toBe(id(91)); // a live lease is left alone

    // Phase 3: 20 confirmed, 21 failed, 22 finalized by a superseded claim id (must match nothing).
    const claimOf = (rid: string) => res.claims.find((c) => c.reservation_id === rid)!.claim_id;
    const before = await usage();
    const fin = await phase3([
      { reservation_id: id(20), claim_id: claimOf(id(20)), deleted: true },
      { reservation_id: id(21), claim_id: claimOf(id(21)), deleted: false },
      { reservation_id: id(22), claim_id: id(90), deleted: true },
    ]);
    expect(fin).toEqual({ deleted: 1, failed: 1, credited_bytes: 20_000 });
    const after = await usage();
    expect(before.org - after.org).toBe(20_000);
    expect(before.cluster - after.cluster).toBe(20_000);

    // Replaying the same confirmation credits nothing a second time.
    const replay = await phase3([{ reservation_id: id(20), claim_id: claimOf(id(20)), deleted: true }]);
    expect(replay).toEqual({ deleted: 0, failed: 0, credited_bytes: 0 });
    expect(await usage()).toEqual(after);

    const final = await superDb.uploadReservation.findMany({ where: { id: { in: [id(20), id(21), id(22)] } }, orderBy: { id: 'asc' } });
    expect(final.map((r) => r.status)).toEqual(['DELETED', 'DELETE_FAILED', 'DELETING']);
    expect(final[0].deletedAt).not.toBeNull();
    expect(final[1].claimId).toBeNull();
  });

  it('closes overdue reports with signed audit rows, alerts an SLA breach once, and finalizes R2 deletions end to end', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
    process.env.R2_BUCKET = 'bbt-live-cron';
    process.env.R2_ACCESS_KEY_ID = 'live-ak';
    process.env.R2_SECRET_ACCESS_KEY = 'live-sk';
    process.env.R2_ACCOUNT_ID = 'acctcron01';
    const past = new Date(Date.now() - HOUR);
    await superDb.uploadReservation.create({ data: reservation(30, { status: 'RESERVED', expiresAt: past }) });

    const before = await usage();
    const summary = await svc.run();
    expect(summary.status).toBe('ok');

    const r10 = await superDb.report.findUniqueOrThrow({ where: { id: id(10) } });
    expect(r10.state).toBe('CLOSED_INCOMPLETE');
    expect(r10.infoTimeoutDue).toBeNull();
    const r11 = await superDb.report.findUniqueOrThrow({ where: { id: id(11) } });
    expect(r11.state).toBe('NEED_MORE_INFO'); // paused: untouched
    const r13 = await superDb.report.findUniqueOrThrow({ where: { id: id(13) } });
    expect(r13.state).toBe('TRIAGING');
    expect(r13.slaTriageAlertedAt).not.toBeNull();

    const events = await superDb.auditEvent.findMany({
      where: { organizationId: ORG, action: { in: ['REPORT_INFO_TIMEOUT_CLOSED', 'REPORT_SLA_TRIAGE_BREACHED'] } },
      orderBy: { action: 'asc' },
    });
    expect(events.map((e) => [e.action, e.actorType, e.actorUserId])).toEqual([
      ['REPORT_INFO_TIMEOUT_CLOSED', 'TIMEOUT', null],
      ['REPORT_SLA_TRIAGE_BREACHED', 'SYSTEM', null],
    ]);
    expect(events.every((e) => e.checkpointSignature && e.checkpointSignature.length > 0)).toBe(true);
    const outbox = await superDb.notificationOutbox.findMany({ where: { reportId: id(10) } });
    expect(outbox.map((o) => [o.eventType, o.recipientEmail])).toEqual([['INFO_TIMEOUT_CLOSED', 'hunter@cron.test']]);
    // FR-5.4: the same run delivered it (dry-run transport: no SMTP host in the harness).
    expect(outbox.map((o) => o.status)).toEqual(['SENT']);
    expect(summary.notifications_sent).toBeGreaterThanOrEqual(1);

    // 30 (new, expired) and 21 (left DELETE_FAILED by the previous test) are both retried and deleted.
    const retried = await superDb.uploadReservation.findMany({ where: { id: { in: [id(21), id(30)] } }, orderBy: { id: 'asc' } });
    expect(retried.map((r) => r.status)).toEqual(['DELETED', 'DELETED']);
    expect(before.org - (await usage()).org).toBe(51_000);
    expect(fetchSpy.mock.calls.some(([url, init]) => String(url as string).includes(`cron/30.bin`) && init?.method === 'DELETE')).toBe(true);

    // A second run finds nothing new for these rows: no duplicate audit rows or alerts.
    await svc.run();
    expect(
      await superDb.auditEvent.count({
        where: { organizationId: ORG, action: { in: ['REPORT_INFO_TIMEOUT_CLOSED', 'REPORT_SLA_TRIAGE_BREACHED'] } },
      }),
    ).toBe(2);
  });

  it('deletes sign-in sessions that ran out and keeps the ones still in use', async () => {
    const session = (n: number, expiresAt: Date) => ({ id: id(n), userId: HUNTER, tokenHash: `cron-session-${n}`, expiresAt });
    await superDb.session.createMany({
      data: [session(90, new Date(Date.now() - HOUR)), session(91, new Date(Date.now() + HOUR))],
    });
    const summary = await svc.run({ fetchImpl: vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch });
    expect(summary.purged_user_sessions).toBeGreaterThanOrEqual(1);
    expect((await superDb.session.findMany({ where: { userId: HUNTER } })).map((s) => s.id)).toEqual([id(91)]);
  });
});
