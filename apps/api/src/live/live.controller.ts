import { Controller, ForbiddenException, type MessageEvent, Query, Req, Sse, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { Observable } from 'rxjs';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { PrismaService } from '../database/prisma.service.js';
import { onLiveSignal } from './live-events.js';

/** How often an open stream proves it may stay open: ended sessions and removed members are cut off. */
export const LIVE_RECHECK_MS = 25_000;

@Controller('v1/live')
@UseGuards(SessionAuthGuard)
export class LiveController {
  constructor(private readonly prisma: PrismaService) {}

  @Sse()
  stream(@CurrentUser('id') userId: string, @Req() req: Request, @Query('orgId') orgId?: string): Observable<MessageEvent> {
    const memberships = ((req as any).user?.memberships ?? []) as Array<{ organizationId: string }>;
    if (orgId && !memberships.some((m) => m.organizationId === orgId)) {
      throw new ForbiddenException('Active membership in this organization is required.');
    }
    const sessionId = (req as any).session?.id as string;

    return new Observable<MessageEvent>((out) => {
      out.next({ type: 'ready', data: '{}' });
      const stop = onLiveSignal((s) => {
        const mine = s.userIds ? s.userIds.includes(userId) : Boolean(orgId) && s.organizationId === orgId && s.exceptUserId !== userId;
        if (mine) out.next({ type: 'change', data: JSON.stringify({ kind: s.kind, reportId: s.reportId }) });
      });
      const timer = setInterval(() => {
        this.stillAllowed(sessionId, userId, orgId)
          .then((ok) => (ok ? out.next({ type: 'ping', data: '{}' }) : out.complete()))
          .catch(() => out.complete());
      }, LIVE_RECHECK_MS);
      return () => {
        clearInterval(timer);
        stop();
      };
    });
  }

  private async stillAllowed(sessionId: string, userId: string, orgId?: string): Promise<boolean> {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId }, select: { expiresAt: true } });
    if (!session || session.expiresAt.getTime() <= Date.now()) return false;
    if (!orgId) return true;
    const member = await this.prisma.withUserContext(userId, (tx) =>
      tx.userMembership.findFirst({ where: { userId, organizationId: orgId, status: 'ACTIVE' }, select: { userId: true } }),
    );
    return member !== null;
  }
}
