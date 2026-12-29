import { afterEach, describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { MembershipRole } from '@prisma/client';
import { SLACK_WEBHOOK_RE, enqueueTeamSlack, formatSlackText, postSlackMessage } from './team-slack.js';
import { SlaAndNotificationsService } from './sla-and-notifications.service.js';
import { decryptSlackWebhook, encryptGithubPat, encryptSlackWebhook, decryptGithubPat } from '../crypto/secret-envelope.util.js';

const HOOK = 'https://hooks.slack.com/services/T0ABCDEF/B0ABCDEF/abcdefghijklmnopqrstuvwx';

describe('team Slack webhook (BR-5.3)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('accepts only Slack incoming-webhook URLs', () => {
    expect(SLACK_WEBHOOK_RE.test(HOOK)).toBe(true);
    for (const bad of [
      'http://hooks.slack.com/services/T0ABCDEF/B0ABCDEF/abcdefghijklmnopqrstuvwx',
      'https://hooks.slack.com.evil.test/services/T0ABCDEF/B0ABCDEF/abcdefghijklmnopqrstuvwx',
      'https://169.254.169.254/latest/meta-data',
      'https://hooks.slack.com/services/T0ABCDEF/B0ABCDEF/abcdefghijklmnopqrstuvwx?x=@internal',
      'https://user@hooks.slack.com/services/T0ABCDEF/B0ABCDEF/abcdefghijklmnopqrstuvwx',
    ]) {
      expect(SLACK_WEBHOOK_RE.test(bad)).toBe(false);
    }
  });

  it('keeps webhook and GitHub envelopes apart', () => {
    const env = encryptSlackWebhook(HOOK);
    expect(env).not.toContain('hooks.slack.com');
    expect(decryptSlackWebhook(env)).toBe(HOOK);
    expect(() => decryptGithubPat(env)).toThrow();
    expect(() => decryptSlackWebhook(encryptGithubPat('ghp_x'))).toThrow();
  });

  it('builds the message from Class A fields only', () => {
    const text = formatSlackText(
      JSON.stringify({ eventType: 'REPORT_STATE_CHANGED', reportId: 'r-1', displayId: 'ACME-7', operationalLabel: 'INJECTION_VULNERABILITY', fromState: 'TRIAGING', toState: 'ACCEPTED', titleCiphertext: 'SECRET' }),
      'https://app.example/',
    );
    expect(text).toBe('Report status changed on ACME-7 [INJECTION_VULNERABILITY]: TRIAGING to ACCEPTED. Open it in BugBountyTracker: https://app.example/workspace?report=r-1');
    expect(text).not.toContain('SECRET');
  });

  it('queues one SLACK row only when the organization has a webhook', async () => {
    const tx = { organization: { findUnique: vi.fn() }, notificationOutbox: { create: vi.fn() } };
    const event = { organizationId: 'o', reportId: 'r', eventType: 'REPORT_SUBMITTED', displayId: 'A-1' };
    tx.organization.findUnique.mockResolvedValueOnce({ slackWebhookCipher: null });
    await enqueueTeamSlack(tx as never, event);
    expect(tx.notificationOutbox.create).not.toHaveBeenCalled();
    tx.organization.findUnique.mockResolvedValueOnce({ slackWebhookCipher: 'v1.x' });
    await enqueueTeamSlack(tx as never, event);
    expect(tx.notificationOutbox.create.mock.calls[0][0].data).toMatchObject({ channel: 'SLACK', recipientEmail: 'org-webhook', eventType: 'REPORT_SUBMITTED' });
  });

  it('posts without following redirects and treats non-2xx as failure', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('ok', { status: 200 }));
    await postSlackMessage(HOOK, 'hi');
    expect(fetchSpy.mock.calls[0][1]).toMatchObject({ method: 'POST', redirect: 'error' });
    fetchSpy.mockResolvedValueOnce(new Response('no', { status: 404 }));
    await expect(postSlackMessage(HOOK, 'hi')).rejects.toThrow(/HTTP 404/);
    await expect(postSlackMessage('https://evil.test/x', 'hi')).rejects.toThrow(/not a Slack/);
  });

  it('lets only the owner set the webhook, validates it and never returns it', async () => {
    const tx = { organization: { update: vi.fn(), findUnique: vi.fn().mockResolvedValue({ slackWebhookCipher: 'v1.x' }) } };
    const prisma = { withTenantContext: vi.fn(async (_o: string, fn: (t: typeof tx) => unknown) => fn(tx)) };
    const svc = new SlaAndNotificationsService(prisma as never, {} as never);
    await expect(svc.saveSlackWebhook('o', MembershipRole.ORG_ADMIN, HOOK)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.saveSlackWebhook('o', MembershipRole.ORG_OWNER, 'https://example.com/hook')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.organization.update).not.toHaveBeenCalled();
    expect(await svc.saveSlackWebhook('o', MembershipRole.ORG_OWNER, HOOK)).toEqual({ configured: true });
    const stored = tx.organization.update.mock.calls[0][0].data.slackWebhookCipher;
    expect(decryptSlackWebhook(stored)).toBe(HOOK);
    expect(await svc.saveSlackWebhook('o', MembershipRole.ORG_OWNER, null)).toEqual({ configured: false });
    expect(tx.organization.update.mock.calls[1][0].data.slackWebhookCipher).toBeNull();
    expect(await svc.getSlackStatus('o', MembershipRole.ORG_ADMIN)).toEqual({ configured: true });
    await expect(svc.getSlackStatus('o', MembershipRole.ORG_DEFENDER)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
