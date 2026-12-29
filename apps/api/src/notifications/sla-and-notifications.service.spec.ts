import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NotificationStatus, MembershipRole } from '@prisma/client';
import * as nodemailer from 'nodemailer';
import { SlaAndNotificationsService } from './sla-and-notifications.service.js';
import { encryptSlackWebhook } from '../crypto/secret-envelope.util.js';

vi.mock('nodemailer', () => ({
  createTransport: vi.fn(),
}));

function extractWhereClause(callArgs: unknown[]): string {
  const fullSql = (callArgs[0] as string[]).join(' ');
  const parts = fullSql.split(/\bWHERE\b/i);
  return parts[1] ?? '';
}

function createMocks() {
  const callOrder: string[] = [];
  const tx = {
    $queryRaw: vi.fn(async () => [] as Array<{ id: string }>),
    $executeRaw: vi.fn(async () => {
      callOrder.push('lock');
      return 1;
    }),
    organization: {
      findUnique: vi.fn(async () => {
        callOrder.push('org');
        return { slug: 'acme-sec' };
      }),
    },
    report: {
      findFirst: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => {
        callOrder.push('read');
        return null;
      }),
      findMany: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    notificationOutbox: {
      create: vi.fn().mockResolvedValue({ id: 'outbox-1', eventType: 'REPORT_DUPLICATE', status: NotificationStatus.PENDING }),
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };

  const prisma = {
    withTenantContext: vi.fn(async (_orgId: string, fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };

  const auditService = {
    appendEvent: vi.fn().mockResolvedValue({
      id: 'audit-1',
      receipt: {
        tenantSeqNo: '7',
        tenantRowHash: 'abc123',
        checkpointSignature: 'sig-ed25519',
      },
    }),
  };

  const service = new SlaAndNotificationsService(prisma as any, auditService as any);
  return { service, tx, prisma, auditService, callOrder };
}

describe('SlaAndNotificationsService (FR-5.3, FR-5.4, FR-7.5)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('dispatchPendingOutbox (FR-5.4 & Audit #132/#135/#137 F8 lease)', () => {
    it('claims rows atomically via $queryRaw lease CTE and guards SENT UPDATE WHERE clause on claim_expires_at', async () => {
      const { service, tx } = createMocks();
      tx.$queryRaw.mockResolvedValueOnce([{ id: 'out-1' }]);
      tx.notificationOutbox.findMany.mockResolvedValueOnce([
        {
          id: 'out-1',
          organizationId: 'org-1',
          eventType: 'REPORT_DUPLICATE',
          recipientEmail: 'sec@acme.test',
          payloadJson: '{"eventType":"REPORT_DUPLICATE"}',
          status: NotificationStatus.PENDING,
          retryCount: 0,
        },
      ]);

      const res = await service.dispatchPendingOutbox('org-1', MembershipRole.ORG_OWNER, 10);

      expect(res).toEqual({
        processed: 1,
        sent: 1,
        failed: 0,
        deliveryMode: 'dry_run',
      });
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
      expect(extractWhereClause(tx.$executeRaw.mock.calls[0] as unknown[])).toContain('claim_expires_at =');
    });

    it('Audit #137 N17: SENT ownership guard returns sent: 0 when Phase 3 $executeRaw matches 0 rows', async () => {
      const { service, tx } = createMocks();
      tx.$queryRaw.mockResolvedValueOnce([{ id: 'out-stolen' }]);
      tx.notificationOutbox.findMany.mockResolvedValueOnce([
        {
          id: 'out-stolen',
          organizationId: 'org-1',
          eventType: 'REPORT_DUPLICATE',
          recipientEmail: 'sec@acme.test',
          payloadJson: '{"eventType":"REPORT_DUPLICATE"}',
          status: NotificationStatus.PENDING,
          retryCount: 0,
        },
      ]);
      tx.$executeRaw.mockResolvedValueOnce(0);

      const res = await service.dispatchPendingOutbox('org-1', MembershipRole.ORG_OWNER, 10);

      expect(res).toEqual({
        processed: 1,
        sent: 0,
        failed: 0,
        deliveryMode: 'dry_run',
      });
      expect(extractWhereClause(tx.$executeRaw.mock.calls[0] as unknown[])).toContain('claim_expires_at =');
    });

    it('Audit #137 N17: FAILED retry ownership guard checks WHERE claim_expires_at = and returns failed: 0 on lost lease', async () => {
      const { service, tx } = createMocks();
      const prevNodeEnv = process.env.NODE_ENV;
      const prevHost = process.env.EMAIL_HOST;
      process.env.NODE_ENV = 'production';
      process.env.EMAIL_HOST = 'smtp.example.test';
      const sendMail = vi.fn().mockRejectedValueOnce(new Error('SMTP 421 temporary failure'));
      vi.mocked(nodemailer.createTransport).mockReturnValueOnce({ sendMail } as any);
      try {
        tx.$queryRaw.mockResolvedValueOnce([{ id: 'out-fail-stolen' }]);
        tx.notificationOutbox.findMany.mockResolvedValueOnce([
          {
            id: 'out-fail-stolen',
            organizationId: 'org-1',
            eventType: 'REPORT_DUPLICATE',
            recipientEmail: 'sec@acme.test',
            payloadJson: '{"eventType":"REPORT_DUPLICATE"}',
            status: NotificationStatus.PENDING,
            retryCount: 1,
          },
        ]);
        tx.$executeRaw.mockResolvedValueOnce(0);

        const res = await service.deliverPendingOutbox('org-1', 10);

        expect(res).toEqual({
          processed: 1,
          sent: 0,
          failed: 0,
          deliveryMode: 'smtp',
        });
        expect(extractWhereClause(tx.$executeRaw.mock.calls[0] as unknown[])).toContain('claim_expires_at =');
      } finally {
        process.env.NODE_ENV = prevNodeEnv;
        if (prevHost !== undefined) {
          process.env.EMAIL_HOST = prevHost;
        } else {
          delete process.env.EMAIL_HOST;
        }
      }
    });

    it('Audit #137 N16/N18: configures dnsTimeout/socket timeouts, enforces 20s hard deadline, and aborts AbortSignal on hung SMTP', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-21T12:00:00.000Z'));
      const { service, tx } = createMocks();
      const prevNodeEnv = process.env.NODE_ENV;
      const prevHost = process.env.EMAIL_HOST;
      process.env.NODE_ENV = 'production';
      process.env.EMAIL_HOST = 'smtp.slow.test';
      let capturedSignal: AbortSignal | undefined;
      const sendMail = vi.fn().mockImplementation((opts: any) => {
        capturedSignal = opts.signal;
        return new Promise(() => {
          // Never resolves (simulates trickling/hung SMTP socket)
        });
      });
      vi.mocked(nodemailer.createTransport).mockReturnValueOnce({ sendMail } as any);
      try {
        tx.$queryRaw.mockResolvedValueOnce([{ id: 'out-hung' }]);
        tx.notificationOutbox.findMany.mockResolvedValueOnce([
          {
            id: 'out-hung',
            organizationId: 'org-1',
            eventType: 'REPORT_DUPLICATE',
            recipientEmail: 'sec@acme.test',
            payloadJson: '{"eventType":"REPORT_DUPLICATE"}',
            status: NotificationStatus.PENDING,
            retryCount: 0,
          },
        ]);

        const promise = service.deliverPendingOutbox('org-1', 10);
        await vi.advanceTimersByTimeAsync(20_005);
        const res = await promise;

        expect(nodemailer.createTransport).toHaveBeenCalledWith(
          expect.objectContaining({
            dnsTimeout: 5_000,
            connectionTimeout: 10_000,
            greetingTimeout: 10_000,
            socketTimeout: 15_000,
          }),
        );
        expect(capturedSignal?.aborted).toBe(true);
        expect(res).toEqual({
          processed: 1,
          sent: 0,
          failed: 1,
          deliveryMode: 'smtp',
        });
      } finally {
        process.env.NODE_ENV = prevNodeEnv;
        if (prevHost !== undefined) {
          process.env.EMAIL_HOST = prevHost;
        } else {
          delete process.env.EMAIL_HOST;
        }
      }
    });

    it('Audit #137 N16/N17: defers remaining items past batch safety cutoff and releases owned lease without burning retryCount', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-21T12:00:00.000Z'));
      const { service, tx } = createMocks();
      const prevNodeEnv = process.env.NODE_ENV;
      const prevHost = process.env.EMAIL_HOST;
      process.env.NODE_ENV = 'production';
      process.env.EMAIL_HOST = 'smtp.example.test';
      const sendMail = vi.fn().mockImplementation(async () => {
        // Advance clock past the 9-minute batch hard cutoff (60s before 10-minute lease expiry)
        vi.setSystemTime(new Date('2026-12-21T12:09:05.000Z'));
        return {};
      });
      vi.mocked(nodemailer.createTransport).mockReturnValueOnce({ sendMail } as any);
      try {
        tx.$queryRaw.mockResolvedValueOnce([{ id: 'out-1' }, { id: 'out-2' }]);
        tx.notificationOutbox.findMany.mockResolvedValueOnce([
          {
            id: 'out-1',
            organizationId: 'org-1',
            eventType: 'REPORT_DUPLICATE',
            recipientEmail: 'first@acme.test',
            payloadJson: '{"eventType":"REPORT_DUPLICATE"}',
            status: NotificationStatus.PENDING,
            retryCount: 0,
          },
          {
            id: 'out-2',
            organizationId: 'org-1',
            eventType: 'REPORT_DUPLICATE',
            recipientEmail: 'second@acme.test',
            payloadJson: '{"eventType":"REPORT_DUPLICATE"}',
            status: NotificationStatus.PENDING,
            retryCount: 0,
          },
        ]);
        // Second call (deferred lease release) returns 0 to verify ownership-guarded release path too
        tx.$executeRaw.mockResolvedValueOnce(1).mockResolvedValueOnce(0);

        const res = await service.deliverPendingOutbox('org-1', 10);

        expect(sendMail).toHaveBeenCalledTimes(1);
        expect(res).toEqual({
          processed: 2,
          sent: 1,
          failed: 0,
          deliveryMode: 'smtp',
        });
        expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
        const deferredSql = ((tx.$executeRaw.mock.calls[1] as unknown[])[0] as string[]).join(' ');
        expect(deferredSql).not.toContain('retry_count');
        expect(extractWhereClause(tx.$executeRaw.mock.calls[1] as unknown[])).toContain('claim_expires_at =');
      } finally {
        process.env.NODE_ENV = prevNodeEnv;
        if (prevHost !== undefined) {
          process.env.EMAIL_HOST = prevHost;
        } else {
          delete process.env.EMAIL_HOST;
        }
      }
    });

    it('skips dispatch when $queryRaw returns 0 unclaimed rows (active lease held by another worker)', async () => {
      const { service, tx } = createMocks();
      tx.$queryRaw.mockResolvedValueOnce([]);

      const res = await service.dispatchPendingOutbox('org-1', MembershipRole.ORG_OWNER, 10);

      expect(res).toEqual({
        processed: 0,
        sent: 0,
        failed: 0,
        deliveryMode: 'dry_run',
      });
      expect(tx.notificationOutbox.findMany).not.toHaveBeenCalled();
      expect(tx.$executeRaw).not.toHaveBeenCalled();
    });

    it('fails closed outside test mode when EMAIL_HOST is unset without incrementing retryCount and releases owned lease', async () => {
      const { service, tx } = createMocks();
      const prevNodeEnv = process.env.NODE_ENV;
      const prevHost = process.env.EMAIL_HOST;
      process.env.NODE_ENV = 'production';
      delete process.env.EMAIL_HOST;
      try {
        tx.$queryRaw.mockResolvedValueOnce([{ id: 'out-prod-1' }]);
        tx.notificationOutbox.findMany.mockResolvedValueOnce([
          {
            id: 'out-prod-1',
            organizationId: 'org-1',
            eventType: 'REPORT_DUPLICATE',
            recipientEmail: 'hunter@research.test',
            payloadJson: '{"eventType":"REPORT_DUPLICATE"}',
            status: NotificationStatus.PENDING,
            retryCount: 0,
          },
        ]);

        const res = await service.deliverPendingOutbox('org-1', 10);

        expect(res).toEqual({
          processed: 1,
          sent: 0,
          failed: 1,
          deliveryMode: 'unconfigured',
        });
        expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
        expect(extractWhereClause(tx.$executeRaw.mock.calls[0] as unknown[])).toContain('claim_expires_at =');
      } finally {
        process.env.NODE_ENV = prevNodeEnv;
        if (prevHost !== undefined) process.env.EMAIL_HOST = prevHost;
      }
    });

    it('BR-5.3: with SMTP unconfigured, email rows still fail closed while Slack rows are posted and marked SENT', async () => {
      const { service, tx } = createMocks();
      const hook = 'https://hooks.slack.com/services/T0ABCDEF/B0ABCDEF/abcdefghijklmnopqrstuvwx';
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('ok', { status: 200 }));
      const prevNodeEnv = process.env.NODE_ENV;
      const prevHost = process.env.EMAIL_HOST;
      const prevKey = process.env.GITHUB_TOKEN_ENCRYPTION_KEY;
      process.env.NODE_ENV = 'production';
      process.env.GITHUB_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64'); // throwaway test key
      delete process.env.EMAIL_HOST;
      try {
        tx.$queryRaw.mockResolvedValueOnce([{ id: 'out-email' }, { id: 'out-slack' }]);
        tx.notificationOutbox.findMany.mockResolvedValueOnce([
          { id: 'out-email', channel: 'EMAIL', eventType: 'REPORT_STATE_CHANGED', recipientEmail: 'h@research.test', payloadJson: '{}', retryCount: 0 },
          { id: 'out-slack', channel: 'SLACK', eventType: 'REPORT_STATE_CHANGED', recipientEmail: null, payloadJson: '{"displayId":"BBT-1"}', retryCount: 0 },
        ]);
        tx.organization.findUnique.mockResolvedValueOnce({ slackWebhookCipher: encryptSlackWebhook(hook) } as never);

        const res = await service.deliverPendingOutbox('org-1', 10);

        expect(res).toEqual({ processed: 2, sent: 1, failed: 1, deliveryMode: 'unconfigured' });
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(fetchSpy.mock.calls[0][0]).toBe(hook);
        // One lease release with lastError for the email row, one owned SENT update for the Slack row.
        expect(tx.$executeRaw).toHaveBeenCalledTimes(2);
        expect(extractWhereClause(tx.$executeRaw.mock.calls[1] as unknown[])).toContain('claim_expires_at =');
      } finally {
        fetchSpy.mockRestore();
        process.env.NODE_ENV = prevNodeEnv;
        if (prevKey !== undefined) process.env.GITHUB_TOKEN_ENCRYPTION_KEY = prevKey;
        else delete process.env.GITHUB_TOKEN_ENCRYPTION_KEY;
        if (prevHost !== undefined) process.env.EMAIL_HOST = prevHost;
      }
    });
  });
});
