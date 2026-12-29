import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';

export type InboxBox = 'inbox' | 'archive';
export type InboxAction = 'read' | 'unread' | 'archive' | 'unarchive' | 'delete' | 'restore';

const CHANGE: Record<InboxAction, (now: Date) => Prisma.UserNotificationUpdateManyMutationInput> = {
  read: (now) => ({ readAt: now }),
  unread: () => ({ readAt: null }),
  archive: (now) => ({ archivedAt: now }),
  unarchive: () => ({ archivedAt: null }),
  delete: (now) => ({ deletedAt: now }),
  restore: () => ({ deletedAt: null }),
};

/** FR-5.6 inbox. Everything runs in the owner's user context, so row-level security limits it to their own rows. */
@Injectable()
export class InboxService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, opts: { organizationId?: string; box: InboxBox; before?: Date; limit: number }) {
    const scope = { userId, deletedAt: null, ...(opts.organizationId ? { organizationId: opts.organizationId } : {}) };
    return this.prisma.withUserContext(userId, async (tx) => {
      const rows = await tx.userNotification.findMany({
        where: {
          ...scope,
          archivedAt: opts.box === 'archive' ? { not: null } : null,
          ...(opts.before ? { createdAt: { lt: opts.before } } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: opts.limit + 1,
      });
      const unread = await tx.userNotification.count({ where: { ...scope, archivedAt: null, readAt: null } });
      return {
        items: rows.slice(0, opts.limit).map((n) => ({
          id: n.id,
          organizationId: n.organizationId,
          reportId: n.reportId,
          eventType: n.eventType,
          displayId: n.displayId,
          operationalLabel: n.operationalLabel,
          fromState: n.fromState,
          toState: n.toState,
          readAt: n.readAt?.toISOString() ?? null,
          archivedAt: n.archivedAt?.toISOString() ?? null,
          createdAt: n.createdAt.toISOString(),
        })),
        hasMore: rows.length > opts.limit,
        unread,
      };
    });
  }

  /** Repeating an action is harmless. Another person's id, or one already purged, answers 404 (FR-5.6c). */
  async apply(userId: string, id: string, action: InboxAction): Promise<{ success: true }> {
    const changed = await this.prisma.withUserContext(userId, (tx) =>
      tx.userNotification.updateMany({ where: { id, userId }, data: CHANGE[action](new Date()) }),
    );
    if (changed.count !== 1) throw new NotFoundException('That notification does not exist.');
    return { success: true };
  }

  async readAll(userId: string, organizationId?: string): Promise<{ success: true; changed: number }> {
    const changed = await this.prisma.withUserContext(userId, (tx) =>
      tx.userNotification.updateMany({
        where: { userId, deletedAt: null, archivedAt: null, readAt: null, ...(organizationId ? { organizationId } : {}) },
        data: { readAt: new Date() },
      }),
    );
    return { success: true, changed: changed.count };
  }
}
