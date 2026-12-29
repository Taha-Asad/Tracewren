import type { Prisma } from '@prisma/client';
import { queueLiveSignal } from '../live/live-events.js';

/** FR-5.6: one in-app notification. Class A fields only, never ciphertext or plaintext of a report. */
export interface InboxEvent {
  organizationId: string;
  reportId: string;
  eventType: string;
  displayId?: string | null;
  operationalLabel?: string | null;
  fromState?: string | null;
  toState?: string | null;
}

type InboxTx = Pick<Prisma.TransactionClient, 'userNotification' | 'programDefender'>;

/**
 * Adds one row per person in the caller's tenant transaction. createMany is used on purpose: it does not read
 * the rows back, and a tenant transaction is not allowed to read anybody's inbox (FR-5.6c).
 */
export async function notifyUsers(tx: InboxTx, event: InboxEvent, userIds: Array<string | null | undefined>, exceptUserId?: string | null): Promise<void> {
  const people = [...new Set(userIds.filter((id): id is string => Boolean(id) && id !== exceptUserId))];
  // Narrow unit-test doubles without the inbox delegate record nothing.
  if (people.length === 0 || typeof tx.userNotification?.createMany !== 'function') return;
  await tx.userNotification.createMany({
    data: people.map((userId) => ({
      userId,
      organizationId: event.organizationId,
      reportId: event.reportId,
      eventType: event.eventType,
      displayId: event.displayId ?? null,
      operationalLabel: event.operationalLabel ?? null,
      fromState: event.fromState ?? null,
      toState: event.toState ?? null,
    })),
  });
  queueLiveSignal(tx, { kind: 'INBOX', organizationId: event.organizationId, reportId: event.reportId, userIds: people });
}

/** The people a report's team notifications go to: every active defender of its program. */
export async function programTeam(tx: InboxTx, organizationId: string, programId: string): Promise<string[]> {
  if (typeof tx.programDefender?.findMany !== 'function') return [];
  const rows = await tx.programDefender.findMany({ where: { organizationId, programId, isActive: true }, select: { userId: true } });
  return (rows ?? []).map((r) => r.userId);
}
