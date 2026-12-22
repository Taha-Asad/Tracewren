import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Matches } from 'class-validator';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { InvitationsService } from './invitations.service.js';

export class InvitationTokenDto {
  @Matches(/^[0-9a-f]{48}$/, { message: 'This invitation link is not valid. Ask for a new one.' })
  token!: string;
}

/** The token travels in the request body, so it does not end up in server access logs. */
@Controller('v1/invitations')
export class InvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('lookup')
  @HttpCode(HttpStatus.OK)
  lookup(@Body() dto: InvitationTokenDto) {
    return this.invitations.lookup(dto.token);
  }

  @UseGuards(SessionAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('accept')
  @HttpCode(HttpStatus.OK)
  accept(@Body() dto: InvitationTokenDto, @CurrentUser() user: { id: string; email: string }) {
    return this.invitations.accept(dto.token, user);
  }
}
