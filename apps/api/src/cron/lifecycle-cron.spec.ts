import { describe, expect, it, vi } from 'vitest';
import { ActorType, ReportState } from '@prisma/client';
import { applyTenantDeadlines, decideDeadlineOutcome, type DeadlineCandidateReport } from './deadline-processor.js';
import { LifecycleCronService } from './lifecycle-cron.service.js';
import { slaRemediationDueFor, slaSeverityForScore, slaTriageDueFor } from '../reports/sla-policy.js';

const NOW = new Date('2026-12-20T12:00:00.000Z');
const PAST = new Date('2026-12-20T11:00:00.000Z');
const FUTURE = new Date('2026-12-20T13:00:00.000Z');
const ORG = '11111111-1111-4111-8111-111111111111';
const REP = (n: number) => `22222222-2222-4222-8222-${String(n).padStart(12, '0')}`;

function report(over: Partial<DeadlineCandidateReport> = {}): DeadlineCandidateReport {
  return {
    id: REP(1),
    displayId: 'BBT-1',
    state: ReportState.TRIAGING,
    stateVersion: 3,
    capacityDeadlinePaused: false,
    infoTimeoutDue: null,
    retestTimeoutDue: null,
    slaTriageDue: null,
    slaRemediationDue: null,
    slaTriageAlertedAt: null,
    slaRemediationAlertedAt: null,
    ...over,
  };
}

describe('SLA policy (FR-5.4 targets)', () => {
  it('maps CVSS bands and falls back to Low', () => {
    expect([9, 9.8, 7, 8.9, 4, 6.9, 3.9, 0, null, undefined, 'abc', '9.1'].map((s) => slaSeverityForScore(s))).toEqual([
      'CRITICAL', 'CRITICAL', 'HIGH', 'HIGH', 'MEDIUM', 'MEDIUM', 'LOW', 'LOW', 'LOW', 'LOW', 'LOW', 'CRITICAL',
    ]);
  });

  it('computes triage and fix windows', () => {
    const h = 3_600_000;
    const d = 24 * h;
    expect(slaTriageDueFor(9.5, NOW).getTime() - NOW.getTime()).toBe(48 * h);
    expect(slaTriageDueFor(7.5, NOW).getTime() - NOW.getTime()).toBe(72 * h);
    expect(slaTriageDueFor(5, NOW).getTime() - NOW.getTime()).toBe(7 * d);
    expect(slaTriageDueFor(null, NOW).getTime() - NOW.getTime()).toBe(14 * d);
    expect(slaRemediationDueFor(9.5, NOW).getTime() - NOW.getTime()).toBe(14 * d);
    expect(slaRemediationDueFor(8, NOW).getTime() - NOW.getTime()).toBe(30 * d);
    expect(slaRemediationDueFor(4, NOW).getTime() - NOW.getTime()).toBe(90 * d);
    expect(slaRemediationDueFor(1, NOW).getTime() - NOW.getTime()).toBe(180 * d);
  });
});

describe('decideDeadlineOutcome', () => {
  it('closes overdue clarification and retest timers', () => {
    expect(decideDeadlineOutcome(report({ state: ReportState.NEED_MORE_INFO, infoTimeoutDue: PAST }), NOW)).toBe('INFO_TIMEOUT_CLOSED');
    expect(decideDeadlineOutcome(report({ state: ReportState.NEED_MORE_INFO, infoTimeoutDue: NOW }), NOW)).toBe('INFO_TIMEOUT_CLOSED');
    expect(decideDeadlineOutcome(report({ state: ReportState.RETEST_PENDING, retestTimeoutDue: PAST }), NOW)).toBe('RETEST_TIMEOUT_CLOSED');
  });

  it('alerts once per breached SLA target', () => {
    expect(decideDeadlineOutcome(report({ state: ReportState.NEW, slaTriageDue: PAST }), NOW)).toBe('SLA_TRIAGE_BREACHED');
    expect(decideDeadlineOutcome(report({ slaTriageDue: PAST, slaTriageAlertedAt: PAST }), NOW)).toBeNull();
    expect(decideDeadlineOutcome(report({ state: ReportState.FIX_PROPOSED, slaRemediationDue: PAST }), NOW)).toBe(
      'SLA_REMEDIATION_BREACHED',
    );
    expect(
      decideDeadlineOutcome(report({ state: ReportState.ACCEPTED, slaRemediationDue: PAST, slaRemediationAlertedAt: PAST }), NOW),
    ).toBeNull();
  });

  it('does nothing when paused, not yet due, or the state moved on', () => {
    expect(
      decideDeadlineOutcome(report({ state: ReportState.NEED_MORE_INFO, infoTimeoutDue: PAST, capacityDeadlinePaused: true }), NOW),
    ).toBeNull();
    expect(decideDeadlineOutcome(report({ state: ReportState.NEED_MORE_INFO, infoTimeoutDue: FUTURE }), NOW)).toBeNull();
    expect(decideDeadlineOutcome(report({ state: ReportState.TRIAGING, infoTimeoutDue: PAST }), NOW)).toBeNull();
    expect(decideDeadlineOutcome(report({ state: ReportState.ACCEPTED, slaTriageDue: PAST }), NOW)).toBeNull();
    expect(decideDeadlineOutcome(report({ state: ReportState.CLOSED_INCOMPLETE, retestTimeoutDue: PAST }), NOW)).toBeNull();
  });
});

function tenantTx(rows: Array<Record<string, unknown>>, orgFound = true) {
  return {
    $queryRaw: vi
      .fn()
      .mockResolvedValueOnce(orgFound ? [{ slug: 'acme' }] : [])
      .mockResolvedValue([]),
    report: { findMany: vi.fn().mockResolvedValue(rows), update: vi.fn().mockResolvedValue({}) },
    notificationOutbox: { create: vi.fn().mockResolvedValue({}) },
  };
}

describe('applyTenantDeadlines', () => {
  it('locks organization then reports, closes with a TIMEOUT audit row and notifies the hunter', async () => {
    const tx = tenantTx([
      { ...report({ state: ReportState.NEED_MORE_INFO, infoTimeoutDue: PAST }), hunter: { email: 'h@x.test' }, assignedDefender: null },
    ]);
    const audit = { appendEvent: vi.fn().mockResolvedValue({}) };
    const res = await applyTenantDeadlines({ tx: tx as never, audit: audit as never, organizationId: ORG, reportIds: [REP(1), REP(1)], now: NOW });

    expect(res.applied).toEqual([{ reportId: REP(1), outcome: 'INFO_TIMEOUT_CLOSED' }]);
    const lockSql = tx.$queryRaw.mock.calls.map((c) => (c[0] as string[]).join('?'));
    expect(lockSql[0]).toMatch(/FROM bbt_core\.organizations[\s\S]*FOR UPDATE/);
    expect(lockSql[1]).toMatch(/FROM bbt_core\.reports[\s\S]*ORDER BY id ASC[\s\S]*FOR UPDATE/);
    expect(tx.report.update).toHaveBeenCalledWith({
      where: { id: REP(1) },
      data: { state: ReportState.CLOSED_INCOMPLETE, stateVersion: 4, infoTimeoutDue: null },
    });
    expect(audit.appendEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: ORG,
        organizationSlug: 'acme',
        actorType: ActorType.TIMEOUT,
        actorUserId: null,
        action: 'REPORT_INFO_TIMEOUT_CLOSED',
        stateVersion: 4,
        fromState: ReportState.NEED_MORE_INFO,
        toState: ReportState.CLOSED_INCOMPLETE,
      }),
      tx,
    );
    expect(tx.notificationOutbox.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ recipientEmail: 'h@x.test', eventType: 'INFO_TIMEOUT_CLOSED' }) }),
    );
  });

  it('records an SLA breach without changing state and notifies the assigned defender', async () => {
    const tx = tenantTx([{ ...report({ slaTriageDue: PAST }), hunter: null, assignedDefender: { email: 'd@x.test' } }]);
    const audit = { appendEvent: vi.fn().mockResolvedValue({}) };
    await applyTenantDeadlines({ tx: tx as never, audit: audit as never, organizationId: ORG, reportIds: [REP(1)], now: NOW });

    expect(tx.report.update).toHaveBeenCalledWith({ where: { id: REP(1) }, data: { slaTriageAlertedAt: NOW } });
    expect(audit.appendEvent).toHaveBeenCalledWith(
      expect.objectContaining({ actorType: ActorType.SYSTEM, action: 'REPORT_SLA_TRIAGE_BREACHED', stateVersion: 3, toState: ReportState.TRIAGING }),
      tx,
    );
    expect(tx.notificationOutbox.create.mock.calls[0][0].data.recipientEmail).toBe('d@x.test');
  });

  it('skips reports whose condition no longer holds under the lock and guests without e-mail', async () => {
    const tx = tenantTx([
      { ...report({ id: REP(1), state: ReportState.TRIAGING, infoTimeoutDue: PAST }), hunter: null, assignedDefender: null },
      { ...report({ id: REP(2), state: ReportState.RETEST_PENDING, retestTimeoutDue: PAST }), hunter: null, assignedDefender: null },
    ]);
    const audit = { appendEvent: vi.fn().mockResolvedValue({}) };
    const res = await applyTenantDeadlines({
      tx: tx as never,
      audit: audit as never,
      organizationId: ORG,
      reportIds: [REP(1), REP(2), REP(3)],
      now: NOW,
    });
    expect(res.applied).toEqual([{ reportId: REP(2), outcome: 'RETEST_TIMEOUT_CLOSED' }]);
    expect(res.skipped).toBe(2); // REP(3) vanished, REP(1) no longer overdue
    expect(tx.notificationOutbox.create).not.toHaveBeenCalled();
  });

  it('does nothing when the organization is gone', async () => {
    const tx = tenantTx([], false);
    const res = await applyTenantDeadlines({ tx: tx as never, audit: { appendEvent: vi.fn() } as never, organizationId: ORG, reportIds: [REP(1)], now: NOW });
    expect(res).toEqual({ organizationId: ORG, applied: [], skipped: 1 });
    expect(tx.report.findMany).not.toHaveBeenCalled();
  });
});

type Phase1 = Record<string, unknown>;

function cronService(phase1Results: Phase1[], opts: { phase3Fails?: boolean; tenantFails?: boolean; resumeFails?: boolean; resumed?: number; outboxTenants?: string[]; notifications?: unknown; expiredSignIns?: { deleted: number; has_more: boolean } } = {}) {
  const calls: string[] = [];
  let p1 = 0;
  const tx = {
    $executeRawUnsafe: vi.fn().mockResolvedValue(0),
    $executeRaw: vi.fn().mockResolvedValue(0),
    $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      if (sql.includes('fn_cron_evaluate_overdue_deadlines')) {
        calls.push('phase1');
        return [{ result: phase1Results[p1++] ?? { locked: true } }];
      }
      if (sql.includes('fn_cron_outbox_tenants')) {
        return (opts.outboxTenants ?? []).map((id) => ({ id }));
      }
      if (sql.includes('fn_cron_resume_capacity_pauses')) {
        calls.push('resume');
        if (opts.resumeFails) throw new Error('lock timeout');
        return [{ resumed: opts.resumed ?? 0 }];
      }
      if (sql.includes('fn_cron_finalize_r2_deletions')) {
        calls.push('phase3');
        if (opts.phase3Fails) throw Object.assign(new Error('canceling statement due to lock timeout'), { code: '55P03' });
        return [{ result: { deleted: 1, failed: 0 } }];
      }
      if (sql.includes('FROM bbt_core.sessions')) {
        return opts.expiredSignIns ? [opts.expiredSignIns] : [];
      }
      if (sql.includes('bbt_core.organizations')) {
        calls.push('tenant');
        if (opts.tenantFails) throw new Error('lock timeout');
        return [{ slug: 'acme' }];
      }
      return [];
    }),
    report: { findMany: vi.fn().mockResolvedValue([]), update: vi.fn() },
    notificationOutbox: { create: vi.fn() },
  };
  const prisma = { $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)) };
  const service = new LifecycleCronService(prisma as never, { appendEvent: vi.fn() } as never, opts.notifications as never);
  return { service, calls, tx };
}

const claim = { reservation_id: 'r1', claim_id: 'c1', organization_id: ORG, r2_object_key: 'k', exact_ciphertext_bytes: 10 };
const fetch204 = vi.fn(async () => ({ status: 204 }));

describe('LifecycleCronService.run', () => {
  it('exits without work when another worker holds the advisory lock', async () => {
    const { service, calls } = cronService([{ locked: false }]);
    const res = await service.run();
    expect(res).toMatchObject({ status: 'ok', skipped_concurrent_run: true, batches: 0, has_more_backlog: false });
    expect(calls).toEqual(['resume', 'phase1']);
  });

  it('runs Phase 1 -> tenant deadlines -> Phase 2 -> Phase 3 per batch and stops at 3 batches', async () => {
    const backlog = {
      locked: true,
      purged_sessions: 200,
      purged_nonces: 1,
      deadlines: [{ report_id: REP(1), organization_id: ORG }],
      claims: [claim],
      has_more_deadline_backlog: true,
      has_more_r2_backlog: false,
      has_more_purge_backlog: true,
    };
    const { service, calls } = cronService([backlog, backlog, backlog, backlog]);
    const res = await service.run({ fetchImpl: fetch204 });
    expect(res.batches).toBe(3);
    expect(calls).toEqual(['resume', 'phase1', 'tenant', 'phase3', 'phase1', 'tenant', 'phase3', 'phase1', 'tenant', 'phase3']);
    expect(res).toMatchObject({ purged_sessions: 600, r2_deleted: 3, has_more_backlog: true, has_more_purge_backlog: true });
  });

  it('stops after one batch when no backlog remains', async () => {
    const { service, calls } = cronService([{ locked: true, deadlines: [], claims: [] }]);
    const res = await service.run();
    expect(calls).toEqual(['resume', 'phase1']);
    expect(res).toMatchObject({ batches: 1, has_more_backlog: false });
  });

  it('starts no new batch once 8 s have elapsed', async () => {
    const readings = [0, 0, 7_999, 8_001];
    const backlog = { locked: true, deadlines: [], claims: [], has_more_purge_backlog: true };
    const { service } = cronService([backlog, backlog, backlog]);
    const res = await service.run({ clock: () => readings.shift() ?? 99_999 });
    expect(res.batches).toBe(2);
    expect(res.has_more_backlog).toBe(true);
  });

  it('reports R2 backlog and no finalization when Phase 3 rolls back', async () => {
    const { service } = cronService([{ locked: true, deadlines: [], claims: [claim] }, { locked: true }], { phase3Fails: true });
    const res = await service.run({ fetchImpl: fetch204 });
    expect(res.r2_deleted).toBe(0);
    expect(res.r2_finalize_failures).toBeGreaterThanOrEqual(1);
    expect(res.has_more_r2_backlog).toBe(true);
    expect(res.has_more_backlog).toBe(true);
  });

  it('keeps deadline backlog when a tenant transaction rolls back', async () => {
    const { service } = cronService(
      [{ locked: true, deadlines: [{ report_id: REP(1), organization_id: ORG }], claims: [] }, { locked: true }],
      { tenantFails: true },
    );
    const res = await service.run();
    expect(res.deadline_tenant_failures).toBeGreaterThanOrEqual(1);
    expect(res.has_more_deadline_backlog).toBe(true);
  });

  it('ignores malformed ids returned by Phase 1', async () => {
    const { service, calls } = cronService([{ locked: true, deadlines: [{ report_id: 'x', organization_id: "1' OR 1=1" }], claims: [] }]);
    await service.run();
    expect(calls).toEqual(['resume', 'phase1']);
  });

  it('applies DB timeouts in every transaction', async () => {
    const { service, tx } = cronService([{ locked: true, deadlines: [{ report_id: REP(1), organization_id: ORG }], claims: [claim] }]);
    await service.run({ fetchImpl: fetch204 });
    const sets = tx.$executeRawUnsafe.mock.calls.map((c) => c[0]);
    // resume + phase 1 + tenant deadlines + phase 3
    expect(sets.filter((s) => s.includes("lock_timeout = '250ms'"))).toHaveLength(4);
    expect(sets.filter((s) => s.includes("statement_timeout = '800ms'"))).toHaveLength(4);
  });

  it('FR-8.4: resumes capacity pauses before evaluating deadlines, and a failed resume does not stop the run', async () => {
    const ok = cronService([{ locked: true }], { resumed: 2 });
    const summary = await ok.service.run({ fetchImpl: fetch204 });
    expect(summary.capacity_pauses_resumed).toBe(2);
    expect(ok.calls.slice(0, 2)).toEqual(['resume', 'phase1']);

    const failing = cronService([{ locked: true }], { resumeFails: true });
    const after = await failing.service.run({ fetchImpl: fetch204 });
    expect(after.capacity_pauses_resumed).toBe(0);
    expect(failing.calls).toContain('phase1');
  });

  it('FR-5.4: delivers pending notifications per tenant after the deadline work, counting failures without stopping', async () => {
    const OTHER = '33333333-3333-4333-8333-333333333333';
    const deliverPendingOutbox = vi
      .fn()
      .mockResolvedValueOnce({ processed: 2, sent: 2, failed: 0 })
      .mockRejectedValueOnce(new Error('smtp down'));
    const { service } = cronService([{ locked: true }], {
      outboxTenants: [ORG, 'not-a-uuid', OTHER],
      notifications: { deliverPendingOutbox },
    });
    const summary = await service.run({ fetchImpl: fetch204 });
    expect(deliverPendingOutbox.mock.calls.map((c) => c[0])).toEqual([ORG, OTHER]);
    expect(summary.notifications_sent).toBe(2);
    expect(summary.notifications_failed).toBe(1);
  });

  it('purges expired user sign-in sessions in bounded batches and propagates purge backlog', async () => {
    const { service } = cronService([], { expiredSignIns: { deleted: 200, has_more: true } });
    const summary = await service.run({ fetchImpl: fetch204 });
    expect(summary.batches).toBe(3);
    expect(summary.purged_user_sessions).toBe(600);
    expect(summary.has_more_purge_backlog).toBe(true);
    expect(summary.has_more_backlog).toBe(true);
  });
});
