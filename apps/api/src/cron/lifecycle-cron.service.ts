import { Injectable, Logger, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SlaAndNotificationsService } from '../notifications/sla-and-notifications.service.js';
import { applyTenantDeadlines } from './deadline-processor.js';
import { deleteClaimedObjects, type FetchLike, type R2Claim, type R2DeletionResult } from './r2-deletion.js';

/**
 * Hourly lifecycle scheduler (SRS FR-5.4 / Section 2.6; DEC-028).
 * Up to 3 sequential batches, each: Phase 1 (DB: purge, list deadlines, claim reservations) ->
 * per-tenant deadline transactions -> Phase 2 (R2 deletes, no DB transaction open) ->
 * Phase 3 (DB: finalize this batch's claims). A batch starts only while backlog remains and
 * elapsed <= 8 s, which leaves the 11-15 s window for the last batch's Phase 3.
 */

export const MAX_BATCHES = 3;
export const BATCH_START_BUDGET_MS = 8_000;
export const DEADLINE_LIMIT = 50;
export const R2_CLAIM_LIMIT = 10;
export const PURGE_LIMIT = 200;
/** FR-5.6c: how long a deleted notification can still be restored. */
export const DELETED_NOTIFICATION_HOURS = 24;

const TX_OPTIONS = { maxWait: 1_000, timeout: 2_000 } as const; // connection wait 1 s (Section 2.6)
const TENANT_TX_OPTIONS = { maxWait: 1_000, timeout: 5_000 } as const;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Phase1Result {
  locked: boolean;
  purged_sessions?: number;
  purged_user_sessions?: number;
  purged_nonces?: number;
  purged_notifications?: number;
  deadlines?: Array<{ report_id: string; organization_id: string }>;
  claims?: R2Claim[];
  has_more_deadline_backlog?: boolean;
  has_more_r2_backlog?: boolean;
  has_more_purge_backlog?: boolean;
}

export interface LifecycleRunSummary {
  status: 'ok';
  skipped_concurrent_run: boolean;
  batches: number;
  purged_sessions: number;
  purged_user_sessions: number;
  purged_nonces: number;
  purged_notifications: number;
  deadlines_applied: number;
  deadline_tenant_failures: number;
  capacity_pauses_resumed: number;
  notifications_sent: number;
  notifications_failed: number;
  r2_deleted: number;
  r2_failed: number;
  r2_finalize_failures: number;
  has_more_backlog: boolean;
  has_more_deadline_backlog: boolean;
  has_more_r2_backlog: boolean;
  has_more_purge_backlog: boolean;
}

@Injectable()
export class LifecycleCronService {
  private readonly logger = new Logger(LifecycleCronService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly notifications?: SlaAndNotificationsService,
  ) {}

  async run(options: { now?: () => Date; clock?: () => number; fetchImpl?: FetchLike } = {}): Promise<LifecycleRunSummary> {
    const clock = options.clock ?? (() => Date.now());
    const nowFn = options.now ?? (() => new Date());
    const startedAt = clock();
    const elapsedMs = () => clock() - startedAt;

    const summary: LifecycleRunSummary = {
      status: 'ok',
      skipped_concurrent_run: false,
      batches: 0,
      purged_sessions: 0,
      purged_user_sessions: 0,
      purged_nonces: 0,
      purged_notifications: 0,
      deadlines_applied: 0,
      deadline_tenant_failures: 0,
      capacity_pauses_resumed: 0,
      notifications_sent: 0,
      notifications_failed: 0,
      r2_deleted: 0,
      r2_failed: 0,
      r2_finalize_failures: 0,
      has_more_backlog: false,
      has_more_deadline_backlog: false,
      has_more_r2_backlog: false,
      has_more_purge_backlog: false,
    };

    // FR-8.4: resume capacity-paused deadlines for tenants that have room again, before evaluating deadlines.
    summary.capacity_pauses_resumed = await this.resumeCapacityPauses(nowFn());

    // Failure-driven backlog is sticky across batches: rows a failed batch left behind (still overdue,
    // or DELETING under an unexpired lease) are invisible to the next batch's Phase 1 but still pending.
    let deadlineFailed = false;
    let r2Failed = false;
    let backlog = true;
    while (backlog && summary.batches < MAX_BATCHES && elapsedMs() <= BATCH_START_BUDGET_MS) {
      const now = nowFn();
      const phase1 = await this.phase1(now);
      if (!phase1.locked) {
        summary.skipped_concurrent_run = true;
        break;
      }
      summary.batches += 1;
      summary.purged_sessions += phase1.purged_sessions ?? 0;
      summary.purged_user_sessions += phase1.purged_user_sessions ?? 0;
      summary.purged_nonces += phase1.purged_nonces ?? 0;
      summary.purged_notifications += phase1.purged_notifications ?? 0;

      const failedTenants = await this.applyDeadlines(phase1.deadlines ?? [], now, summary);
      if (failedTenants > 0) deadlineFailed = true; // left untouched; a later run picks them up again

      let r2More = phase1.has_more_r2_backlog === true;
      const claims = phase1.claims ?? [];
      if (claims.length > 0) {
        const results = await deleteClaimedObjects({ claims, elapsedMs, fetchImpl: options.fetchImpl });
        const finalized = await this.phase3(results);
        if (finalized) {
          summary.r2_deleted += finalized.deleted;
          summary.r2_failed += finalized.failed;
          if (finalized.failed > 0) r2Failed = true;
        } else {
          // Rolled back: rows stay DELETING until their 2-minute lease expires and are reclaimed.
          summary.r2_finalize_failures += 1;
          r2Failed = true;
        }
      }

      const deadlineMore = phase1.has_more_deadline_backlog === true;
      summary.has_more_deadline_backlog = deadlineMore || deadlineFailed;
      summary.has_more_r2_backlog = r2More || r2Failed;
      summary.has_more_purge_backlog = phase1.has_more_purge_backlog === true;
      // Only fresh Phase 1 backlog justifies another batch now; retrying failures waits for the next run.
      backlog = deadlineMore || r2More || summary.has_more_purge_backlog;
    }
    // FR-5.4: deliver pending notifications (including the alerts queued above) with the time left.
    if (!summary.skipped_concurrent_run && elapsedMs() <= BATCH_START_BUDGET_MS) {
      await this.deliverOutbox(elapsedMs, summary);
    }
    summary.has_more_backlog =
      summary.has_more_deadline_backlog || summary.has_more_r2_backlog || summary.has_more_purge_backlog;
    return summary;
  }

  private async deliverOutbox(elapsedMs: () => number, summary: LifecycleRunSummary): Promise<void> {
    if (!this.notifications) return;
    let tenants: string[];
    try {
      const rows = await this.prisma.$transaction(async (tx) => {
        await this.setLocalTimeouts(tx);
        return tx.$queryRaw<Array<{ id: string }>>`SELECT bbt_core.fn_cron_outbox_tenants(20) AS id`;
      }, TX_OPTIONS);
      tenants = rows.map((r) => r.id).filter((id) => UUID_REGEX.test(id));
    } catch (err) {
      this.logger.warn(`Outbox tenant listing failed: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    for (const organizationId of tenants) {
      if (elapsedMs() > BATCH_START_BUDGET_MS) break;
      try {
        const result = await this.notifications.deliverPendingOutbox(organizationId, 25);
        summary.notifications_sent += result.sent;
        summary.notifications_failed += result.failed;
      } catch (err) {
        summary.notifications_failed += 1;
        this.logger.warn(`Outbox delivery failed for a tenant: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  private async resumeCapacityPauses(now: Date): Promise<number> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.setLocalTimeouts(tx);
        const rows = await tx.$queryRaw<Array<{ resumed: number }>>`
          SELECT bbt_core.fn_cron_resume_capacity_pauses(${now}::timestamptz, ${PURGE_LIMIT}::int) AS resumed`;
        return Number(rows[0]?.resumed ?? 0);
      }, TX_OPTIONS);
    } catch (err) {
      // Non-fatal: paused reports stay paused (the safe direction) and the next run retries.
      this.logger.warn(`Capacity pause resume failed: ${err instanceof Error ? err.message : String(err)}`);
      return 0;
    }
  }

  private async phase1(now: Date): Promise<Phase1Result> {
    return this.prisma.$transaction(async (tx) => {
      await this.setLocalTimeouts(tx);
      const rows = await tx.$queryRaw<Array<{ result: Phase1Result }>>`
        SELECT bbt_core.fn_cron_evaluate_overdue_deadlines(
          ${now}::timestamptz, ${DEADLINE_LIMIT}::int, ${R2_CLAIM_LIMIT}::int, ${PURGE_LIMIT}::int
        ) AS result`;
      const result = rows[0]?.result ?? { locked: false };
      if (!result.locked) return result;
      // FR-5.6d: deleted inbox rows join this transaction's bounded purge, after their time for Undo.
      const inbox = await tx.$queryRaw<Array<{ result: { purged: number; has_more: boolean } }>>`
        SELECT bbt_core.fn_cron_purge_deleted_notifications(
          ${now}::timestamptz, make_interval(hours => ${DELETED_NOTIFICATION_HOURS}::int), ${PURGE_LIMIT}::int
        ) AS result`;
      const purge = inbox?.[0]?.result;
      // Bounded cleanup of expired user sign-in sessions (bbt_core.sessions).
      const expiredUserSessions = await tx.$queryRaw<Array<{ deleted: number; has_more: boolean }>>`
        WITH doomed AS (
          SELECT id FROM bbt_core.sessions
          WHERE expires_at < ${now}::timestamptz
          ORDER BY expires_at ASC
          LIMIT ${PURGE_LIMIT + 1}::int
          FOR UPDATE SKIP LOCKED
        ),
        removed AS (
          DELETE FROM bbt_core.sessions
          WHERE id IN (SELECT id FROM doomed LIMIT ${PURGE_LIMIT}::int)
          RETURNING 1
        )
        SELECT (SELECT COUNT(*)::int FROM removed) AS deleted,
               ((SELECT COUNT(*) FROM doomed) > ${PURGE_LIMIT}::int) AS has_more`;
      const userSessionPurge = expiredUserSessions?.[0];
      return {
        ...result,
        purged_user_sessions: userSessionPurge?.deleted ?? 0,
        purged_notifications: purge?.purged ?? 0,
        has_more_purge_backlog:
          result.has_more_purge_backlog === true ||
          purge?.has_more === true ||
          userSessionPurge?.has_more === true,
      };
    }, TX_OPTIONS);
  }

  private async applyDeadlines(
    deadlines: Array<{ report_id: string; organization_id: string }>,
    now: Date,
    summary: LifecycleRunSummary,
  ): Promise<number> {
    const byOrg = new Map<string, string[]>();
    for (const d of deadlines) {
      if (!UUID_REGEX.test(d.organization_id) || !UUID_REGEX.test(d.report_id)) continue;
      const list = byOrg.get(d.organization_id) ?? [];
      list.push(d.report_id);
      byOrg.set(d.organization_id, list);
    }

    let failures = 0;
    for (const organizationId of [...byOrg.keys()].sort()) {
      try {
        const result = await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_catalog.set_config('app.current_tenant_id', ${organizationId}, true)`;
          await this.setLocalTimeouts(tx);
          return applyTenantDeadlines({
            tx,
            audit: this.audit,
            organizationId,
            reportIds: byOrg.get(organizationId) ?? [],
            now,
          });
        }, TENANT_TX_OPTIONS);
        summary.deadlines_applied += result.applied.length;
      } catch (err) {
        failures += 1;
        summary.deadline_tenant_failures += 1;
        this.logger.warn(
          `Deadline batch for organization ${organizationId} rolled back: ${err instanceof Error ? err.message : 'unknown error'}`,
        );
      }
    }
    return failures;
  }

  private async phase3(results: R2DeletionResult[]): Promise<{ deleted: number; failed: number } | null> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.setLocalTimeouts(tx);
        const rows = await tx.$queryRaw<Array<{ result: { deleted: number; failed: number } }>>`
          SELECT bbt_core.fn_cron_finalize_r2_deletions(${JSON.stringify(results)}::jsonb) AS result`;
        return rows[0]?.result ?? null;
      }, TX_OPTIONS);
    } catch (err) {
      this.logger.warn(`R2 finalization rolled back: ${err instanceof Error ? err.message : 'unknown error'}`);
      return null;
    }
  }

  private async setLocalTimeouts(tx: Prisma.TransactionClient): Promise<void> {
    await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '250ms'`);
    await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = '800ms'`);
  }
}
