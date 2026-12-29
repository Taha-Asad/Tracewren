import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { MembershipRole } from '@prisma/client';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { CurrentOrganization } from '../auth/decorators/current-org.decorator.js';
import { SlaAndNotificationsService } from './sla-and-notifications.service.js';
import { RequireStepUpMfa } from '../auth/decorators/step-up-mfa.decorator.js';
import {
  DispatchOutboxDto,
  SaveSlackWebhookDto,
} from './dto/sla-and-notifications.dto.js';

const roleOf = (req: Request) => (req as { activeMembership?: { role?: MembershipRole } }).activeMembership?.role;

@Controller('v1')
@UseGuards(SessionAuthGuard, TenantScopeGuard)
export class SlaAndNotificationsController {
  constructor(private readonly slaAndNotifications: SlaAndNotificationsService) {}

  @Post('notifications/dispatch')
  @HttpCode(HttpStatus.OK)
  dispatchOutbox(
    @CurrentOrganization('id') orgId: string,
    @Req() req: Request,
    @Body() dto: DispatchOutboxDto,
  ) {
    const role = (req as { activeMembership?: { role?: MembershipRole } }).activeMembership?.role;
    return this.slaAndNotifications.dispatchPendingOutbox(orgId, role, dto?.limit ?? 25);
  }

  @Get('notifications/slack')
  slackStatus(@CurrentOrganization('id') orgId: string, @Req() req: Request) {
    return this.slaAndNotifications.getSlackStatus(orgId, roleOf(req));
  }

  // BR-5.3: the webhook is a bearer secret for the team's channel; changing it needs a fresh TOTP step-up.
  @Put('notifications/slack')
  @RequireStepUpMfa()
  saveSlack(@CurrentOrganization('id') orgId: string, @Req() req: Request, @Body() dto: SaveSlackWebhookDto) {
    return this.slaAndNotifications.saveSlackWebhook(orgId, roleOf(req), dto.webhookUrl ?? null);
  }
}
