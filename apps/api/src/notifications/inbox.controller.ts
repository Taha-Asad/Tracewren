import { BadRequestException, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { InboxService, type InboxAction } from './inbox.service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIONS: InboxAction[] = ['read', 'unread', 'archive', 'unarchive', 'delete', 'restore'];

function orgFilter(orgId?: string): string | undefined {
  if (!orgId) return undefined;
  if (!UUID_RE.test(orgId)) throw new BadRequestException('orgId must be an organization id.');
  return orgId;
}

/** FR-5.6: the signed-in person's own inbox. No tenant guard: researchers have no membership, and RLS limits rows to the owner. */
@Controller('v1/notifications/inbox')
@UseGuards(SessionAuthGuard)
export class InboxController {
  constructor(private readonly inbox: InboxService) {}

  @Get()
  list(
    @CurrentUser('id') userId: string,
    @Query('orgId') orgId?: string,
    @Query('box') box?: string,
    @Query('before') before?: string,
    @Query('limit') limit?: string,
  ) {
    const beforeDate = before ? new Date(before) : undefined;
    if (beforeDate && Number.isNaN(beforeDate.getTime())) throw new BadRequestException('before must be an ISO date.');
    const take = Math.min(Math.max(Number.parseInt(limit ?? '30', 10) || 30, 1), 100);
    return this.inbox.list(userId, { organizationId: orgFilter(orgId), box: box === 'archive' ? 'archive' : 'inbox', before: beforeDate, limit: take });
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  readAll(@CurrentUser('id') userId: string, @Query('orgId') orgId?: string) {
    return this.inbox.readAll(userId, orgFilter(orgId));
  }

  @Post(':id/:action')
  @HttpCode(HttpStatus.OK)
  apply(@CurrentUser('id') userId: string, @Param('id', new ParseUUIDPipe()) id: string, @Param('action') action: string) {
    if (!ACTIONS.includes(action as InboxAction)) throw new BadRequestException(`action must be one of ${ACTIONS.join(', ')}.`);
    return this.inbox.apply(userId, id, action as InboxAction);
  }
}
