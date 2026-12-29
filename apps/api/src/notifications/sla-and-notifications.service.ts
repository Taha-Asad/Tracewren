import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { NotificationStatus, MembershipRole } from '@prisma/client';
import * as nodemailer from 'nodemailer';
import { PrismaService } from '../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { decryptSlackWebhook, encryptSlackWebhook } from '../crypto/secret-envelope.util.js';
import { SLACK_CHANNEL, SLACK_WEBHOOK_RE, formatSlackText, postSlackMessage } from './team-slack.js';

// FR-5.5a duplicate linking runs through the audited lifecycle transition (PATCH v1/reports/:id/state),
// which enforces the state machine, the stateVersion check, the ordered row locks and the outbox row.
const ADMIN_ROLES: ReadonlySet<MembershipRole> = new Set<MembershipRole>([
  MembershipRole.ORG_OWNER,
  MembershipRole.ORG_ADMIN,
]);

/** Max outbox rows per dispatch batch. */
const MAX_OUTBOX_BATCH_SIZE = 20;
/** Lease duration in milliseconds (10 minutes). */
const OUTBOX_LEASE_MS = 10 * 60 * 1000;
/** Stop starting new sends once within 60 seconds of lease expiry so Phase 2 + Phase 3 cannot outlive the lease. */
const BATCH_LEASE_SAFETY_MARGIN_MS = 60 * 1000;
/** Hard wall-clock deadline per email (caps slow/trickling SMTP servers regardless of socket inactivity timeouts). */
const PER_EMAIL_HARD_DEADLINE_MS = 20_000;
const SMTP_DNS_TIMEOUT_MS = 5_000;
const SMTP_CONNECTION_TIMEOUT_MS = 10_000;
const SMTP_GREETING_TIMEOUT_MS = 10_000;
const SMTP_SOCKET_TIMEOUT_MS = 15_000;

@Injectable()
export class SlaAndNotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private async sendWithHardDeadline(
    transporter: nodemailer.Transporter,
    mailOptions: nodemailer.SendMailOptions,
    timeoutMs: number,
  ): Promise<void> {
    const abortController = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const optionsWithSignal = {
        ...mailOptions,
        signal: abortController.signal,
      } as nodemailer.SendMailOptions;
      await Promise.race([
        transporter.sendMail(optionsWithSignal),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            abortController.abort();
            reject(new Error(`SMTP send exceeded hard wall-clock deadline (${timeoutMs}ms)`));
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * FR-5.4: Dispatch PENDING Class A NotificationOutbox rows for the active organization.
   * Sends via SMTP when EMAIL_HOST is configured outside test mode; otherwise performs
   * safe dry-run delivery in tests and fails closed without burning retries when unconfigured.
   */
  async dispatchPendingOutbox(
    organizationId: string,
    actorRole: MembershipRole | undefined,
    limit = MAX_OUTBOX_BATCH_SIZE,
  ) {
    if (!actorRole || !ADMIN_ROLES.has(actorRole)) {
      throw new ForbiddenException('Only ORG_OWNER or ORG_ADMIN can dispatch notification outbox (FR-5.4).');
    }
    return this.deliverPendingOutbox(organizationId, limit);
  }

  /**
   * Delivers one tenant's PENDING outbox rows; used by admins and the hourly cron (FR-5.4).
   * - Phase 1 atomically claims and leases rows with an exact per-run `leaseExpiresAt` timestamp
   *   via `FOR UPDATE SKIP LOCKED` (no unleased fallback).
   * - Phase 2 performs SMTP network I/O outside any DB transaction with explicit Nodemailer
   *   timeouts (`dnsTimeout`, `connectionTimeout`, `greetingTimeout`, `socketTimeout`), a hard
   *   per-email wall-clock deadline (`PER_EMAIL_HARD_DEADLINE_MS`), and a hard batch cutoff
   *   60 seconds before `leaseExpiresAt` so a batch cannot outlive its lease even against a
   *   slow/trickling SMTP server.
   * - Phase 3 updates status and releases `claim_expires_at` strictly conditioned on
   *   `status = 'PENDING' AND claim_expires_at = leaseExpiresAt` (lease ownership check).
   */
  async deliverPendingOutbox(organizationId: string, limit = MAX_OUTBOX_BATCH_SIZE) {
    const boundedLimit = Math.min(Math.max(1, limit), MAX_OUTBOX_BATCH_SIZE);
    const smtpHost = process.env.EMAIL_HOST?.trim();
    const isTestEnv = process.env.NODE_ENV === 'test';
    const useLiveSmtp = Boolean(smtpHost) && !isTestEnv;
    const transporter = useLiveSmtp
      ? nodemailer.createTransport({
          host: smtpHost,
          port: Number(process.env.EMAIL_PORT || 587),
          secure: process.env.EMAIL_SECURE === 'true',
          dnsTimeout: SMTP_DNS_TIMEOUT_MS,
          connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
          greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
          socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
          auth:
            process.env.EMAIL_USER && process.env.EMAIL_PASS
              ? { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS }
              : undefined,
        })
      : null;

    // Exact millisecond-precision lease timestamp owned by this invocation (matches TIMESTAMPTZ(3)).
    const leaseExpiresAt = new Date(Date.now() + OUTBOX_LEASE_MS);
    const batchHardStopAtMs = leaseExpiresAt.getTime() - BATCH_LEASE_SAFETY_MARGIN_MS;

    // Phase 1: Short RLS transaction that atomically claims and leases PENDING rows.
    const pending = await this.prisma.withTenantContext(organizationId, async (tx) => {
      const claimedIds = await tx.$queryRaw<Array<{ id: string }>>`
        WITH claimed AS (
          SELECT id
          FROM bbt_core.notification_outbox
          WHERE organization_id = ${organizationId}::uuid
            AND status = 'PENDING'::bbt_core.notification_status
            AND (claim_expires_at IS NULL OR claim_expires_at < NOW())
          ORDER BY created_at ASC
          LIMIT ${boundedLimit}
          FOR UPDATE SKIP LOCKED
        )
        UPDATE bbt_core.notification_outbox o
        SET claim_expires_at = ${leaseExpiresAt}::timestamptz(3)
        FROM claimed
        WHERE o.id = claimed.id
        RETURNING o.id
      `;
      if (claimedIds.length === 0) return [];
      return tx.notificationOutbox.findMany({
        where: {
          organizationId,
          id: { in: claimedIds.map((r) => r.id) },
          status: NotificationStatus.PENDING,
        },
        orderBy: { createdAt: 'asc' },
      });
    });

    if (pending.length === 0) {
      return {
        processed: 0,
        sent: 0,
        failed: 0,
        deliveryMode: transporter ? 'smtp' : isTestEnv ? 'dry_run' : 'unconfigured',
      };
    }

    // Fail closed when SMTP is unconfigured outside tests: release owned lease & record lastError without burning
    // retryCount. This applies to email rows only; BR-5.3 Slack rows do not depend on SMTP.
    const unconfiguredEmail = !transporter && !isTestEnv ? pending.filter((item) => item.channel !== SLACK_CHANNEL) : [];
    const deliverable = pending.filter((item) => !unconfiguredEmail.includes(item));
    if (unconfiguredEmail.length > 0) {
      const unconfiguredError = 'SMTP delivery is not configured (EMAIL_HOST is unset).';
      await this.prisma.withTenantContext(organizationId, async (tx) => {
        for (const item of unconfiguredEmail) {
          await tx.$executeRaw`
            UPDATE bbt_core.notification_outbox
            SET last_error = ${unconfiguredError},
                claim_expires_at = NULL
            WHERE id = ${item.id}::uuid
              AND organization_id = ${organizationId}::uuid
              AND status = 'PENDING'::bbt_core.notification_status
              AND claim_expires_at = ${leaseExpiresAt}::timestamptz(3)
          `;
        }
      });
      if (deliverable.length === 0) {
        return {
          processed: pending.length,
          sent: 0,
          failed: pending.length,
          deliveryMode: 'unconfigured',
        };
      }
    }

    // BR-5.3: read the team webhook once, in its own short transaction, only when the batch holds Slack rows.
    // Network delivery stays outside every database transaction.
    let slackUrl: string | null = null;
    if (deliverable.some((item) => item.channel === SLACK_CHANNEL)) {
      const org = await this.prisma.withTenantContext(organizationId, (tx) =>
        tx.organization.findUnique({ where: { id: organizationId }, select: { slackWebhookCipher: true } }),
      );
      slackUrl = org?.slackWebhookCipher ? decryptSlackWebhook(org.slackWebhookCipher) : null;
    }
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';

    // Phase 2: Perform SMTP delivery OUTSIDE any database transaction, respecting hard wall-clock deadlines.
    const outcomes: Array<{ id: string; status: 'sent' | 'failed' | 'deferred'; retryCount: number; error: string | null }> = [];
    for (const item of deliverable) {
      const remainingMs = batchHardStopAtMs - Date.now();
      if (remainingMs <= 0) {
        // Hard batch cutoff reached before lease expiry: release lease cleanly without burning retryCount.
        outcomes.push({ id: item.id, status: 'deferred', retryCount: item.retryCount, error: null });
        continue;
      }
      try {
        if (item.channel === SLACK_CHANNEL) {
          // Slack posts carry Class A fields only; postSlackMessage refuses redirects and times out at 5 s,
          // well inside the per-item deadline. Tests never reach the network.
          if (!slackUrl) throw new Error('The team webhook was removed before delivery.');
          if (!isTestEnv) await postSlackMessage(slackUrl, formatSlackText(item.payloadJson, frontendUrl));
        } else if (transporter) {
          const perEmailDeadline = Math.min(PER_EMAIL_HARD_DEADLINE_MS, remainingMs);
          await this.sendWithHardDeadline(
            transporter,
            {
              from: process.env.EMAIL_FROM || 'noreply@bugbountytracker.local',
              to: item.recipientEmail,
              subject: `[BugBountyTracker] ${item.eventType}`,
              text: item.payloadJson,
            },
            perEmailDeadline,
          );
        }
        outcomes.push({ id: item.id, status: 'sent', retryCount: item.retryCount, error: null });
      } catch (err) {
        const message = err instanceof Error ? err.message.slice(0, 500) : 'SMTP dispatch error';
        outcomes.push({ id: item.id, status: 'failed', retryCount: item.retryCount, error: message });
      }
    }

    // Phase 3: Short RLS write transaction conditioned on status=PENDING AND owned leaseExpiresAt.
    let sent = 0;
    let failed = 0;
    await this.prisma.withTenantContext(organizationId, async (tx) => {
      for (const outcome of outcomes) {
        if (outcome.status === 'sent') {
          const affected = await tx.$executeRaw`
            UPDATE bbt_core.notification_outbox
            SET status = 'SENT'::bbt_core.notification_status,
                sent_at = NOW(),
                last_error = NULL,
                claim_expires_at = NULL
            WHERE id = ${outcome.id}::uuid
              AND organization_id = ${organizationId}::uuid
              AND status = 'PENDING'::bbt_core.notification_status
              AND claim_expires_at = ${leaseExpiresAt}::timestamptz(3)
          `;
          if (Number(affected) === 1) sent += 1;
        } else if (outcome.status === 'failed') {
          const nextRetry = outcome.retryCount + 1;
          const nextStatus = nextRetry >= 5 ? NotificationStatus.FAILED : NotificationStatus.PENDING;
          const affected = await tx.$executeRaw`
            UPDATE bbt_core.notification_outbox
            SET status = ${nextStatus}::bbt_core.notification_status,
                retry_count = ${nextRetry},
                last_error = ${outcome.error},
                claim_expires_at = NULL
            WHERE id = ${outcome.id}::uuid
              AND organization_id = ${organizationId}::uuid
              AND status = 'PENDING'::bbt_core.notification_status
              AND claim_expires_at = ${leaseExpiresAt}::timestamptz(3)
          `;
          if (Number(affected) === 1) failed += 1;
        } else {
          // Deferred before lease expiry: release our owned lease without incrementing retryCount.
          await tx.$executeRaw`
            UPDATE bbt_core.notification_outbox
            SET claim_expires_at = NULL
            WHERE id = ${outcome.id}::uuid
              AND organization_id = ${organizationId}::uuid
              AND status = 'PENDING'::bbt_core.notification_status
              AND claim_expires_at = ${leaseExpiresAt}::timestamptz(3)
          `;
        }
      }
    });

    return {
      processed: pending.length,
      sent,
      failed: failed + unconfiguredEmail.length,
      deliveryMode: transporter ? 'smtp' : isTestEnv ? 'dry_run' : 'unconfigured',
    };
  }

  /** BR-5.3: whether a team webhook is configured. The URL itself is a secret and is never returned. */
  async getSlackStatus(organizationId: string, actorRole: MembershipRole | undefined) {
    if (!actorRole || !ADMIN_ROLES.has(actorRole)) {
      throw new ForbiddenException('Only ORG_OWNER or ORG_ADMIN can view notification settings.');
    }
    const org = await this.prisma.withTenantContext(organizationId, (tx) =>
      tx.organization.findUnique({ where: { id: organizationId }, select: { slackWebhookCipher: true } }),
    );
    return { configured: Boolean(org?.slackWebhookCipher) };
  }

  /** BR-5.3: sets or removes the team webhook. ORG_OWNER only; the route also requires a fresh TOTP step-up. */
  async saveSlackWebhook(organizationId: string, actorRole: MembershipRole | undefined, webhookUrl: string | null) {
    if (actorRole !== MembershipRole.ORG_OWNER) {
      throw new ForbiddenException('Only the organization owner can change the team webhook.');
    }
    const url = webhookUrl?.trim() || null;
    if (url && !SLACK_WEBHOOK_RE.test(url)) {
      throw new BadRequestException('Use a Slack incoming webhook URL (https://hooks.slack.com/services/...).');
    }
    await this.prisma.withTenantContext(organizationId, (tx) =>
      tx.organization.update({ where: { id: organizationId }, data: { slackWebhookCipher: url ? encryptSlackWebhook(url) : null } }),
    );
    return { configured: Boolean(url) };
  }
}
