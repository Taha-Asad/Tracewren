import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from '@nestjs/common';
import { EmailService } from './email.service.js';
import { SendInvitationDto } from './dto/send-invitation.dto.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { CurrentOrganization } from '../auth/decorators/current-org.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { RequireStepUpMfa } from '../auth/decorators/step-up-mfa.decorator.js';

@Controller('v1/invitations')
@UseGuards(SessionAuthGuard, TenantScopeGuard)
export class EmailController {
  constructor(private readonly emailService: EmailService) {}

  // FR-1.3c (3): adding a member requires a fresh TOTP step-up.
  @Post('send')
  @RequireStepUpMfa()
  @HttpCode(HttpStatus.OK)
  async sendInvitation(@CurrentUser('id') userId: string, @CurrentOrganization('id') orgId: string, @Body() dto: SendInvitationDto) {
    return this.emailService.sendProgramInvitation({ ...dto, organizationId: orgId }, userId, orgId);
  }

  @Get('outbox')
  async getOutbox(@CurrentUser('id') userId: string, @CurrentOrganization('id') orgId: string, @Query('limit') limit?: string) {
    const parsed = limit ? parseInt(limit, 10) : 20;
    const clampedLimit = Number.isNaN(parsed) ? 20 : Math.min(Math.max(parsed, 1), 100);
    return this.emailService.getOutboxMessages(clampedLimit, userId, orgId);
  }
}
