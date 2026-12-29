import { NotificationStatus, type Prisma } from '@prisma/client';

/**
 * BR-5.3 team notifications to a Slack-compatible incoming webhook. Only Slack's own webhook host is accepted,
 * so a stored URL can never point the server at another address (SSRF), and messages carry Class A metadata only.
 */
export const SLACK_WEBHOOK_RE = /^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9]{6,32}\/[A-Za-z0-9]{6,32}\/[A-Za-z0-9]{16,64}$/;
export const SLACK_CHANNEL = 'SLACK';
/** recipient_email is NOT NULL; team rows go to the organization's webhook, not a person. */
export const SLACK_RECIPIENT = 'org-webhook';

export interface TeamEvent {
  organizationId: string;
  reportId: string;
  eventType: string;
  displayId: string | null;
  operationalLabel?: string | null;
  fromState?: string | null;
  toState?: string | null;
}

type OutboxTx = Pick<Prisma.TransactionClient, 'organization' | 'notificationOutbox'>;

/** Queues one team message per event, only when the organization has a webhook configured. */
export async function enqueueTeamSlack(tx: OutboxTx, event: TeamEvent): Promise<void> {
  // Notification only: a client without the organization delegate (narrow unit-test doubles) queues nothing.
  if (typeof tx.organization?.findUnique !== 'function') return;
  const org = await tx.organization.findUnique({ where: { id: event.organizationId }, select: { slackWebhookCipher: true } });
  if (!org?.slackWebhookCipher) return;
  await tx.notificationOutbox.create({
    data: {
      organizationId: event.organizationId,
      reportId: event.reportId,
      eventType: event.eventType,
      channel: SLACK_CHANNEL,
      recipientEmail: SLACK_RECIPIENT,
      payloadJson: JSON.stringify({
        eventType: event.eventType,
        reportId: event.reportId,
        displayId: event.displayId,
        operationalLabel: event.operationalLabel ?? null,
        fromState: event.fromState ?? null,
        toState: event.toState ?? null,
      }),
      status: NotificationStatus.PENDING,
    },
  });
}

const EVENT_TEXT: Record<string, string> = {
  REPORT_SUBMITTED: 'New encrypted report',
  REPORT_STATE_CHANGED: 'Report status changed',
};

/** Builds the message from Class A fields only; it never reads ciphertext columns. */
export function formatSlackText(payloadJson: string, frontendUrl: string): string {
  const p = JSON.parse(payloadJson) as Record<string, string | null>;
  const label = p.operationalLabel ? ` [${p.operationalLabel}]` : '';
  const what = EVENT_TEXT[p.eventType ?? ''] ?? (p.eventType ?? 'Update').replace(/_/g, ' ').toLowerCase();
  const move = p.fromState && p.toState && p.fromState !== p.toState ? `: ${p.fromState} to ${p.toState}` : p.toState ? `: ${p.toState}` : '';
  const link = `${frontendUrl.replace(/\/$/, '')}/workspace?report=${encodeURIComponent(p.reportId ?? '')}`;
  return `${what} on ${p.displayId ?? 'a report'}${label}${move}. Open it in BugBountyTracker: ${link}`;
}

/** Posts to the webhook without following redirects, with a short timeout; a non-2xx answer is an error. */
export async function postSlackMessage(webhookUrl: string, text: string): Promise<void> {
  if (!SLACK_WEBHOOK_RE.test(webhookUrl)) throw new Error('Stored webhook URL is not a Slack incoming webhook.');
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Slack webhook answered HTTP ${res.status}`);
}
