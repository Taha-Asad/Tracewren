import { Body, Controller, Headers, HttpCode, HttpStatus, Ip, Post, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../auth/decorators/public.decorator.js';
import { AccountService } from './account.service.js';
import { ConfirmPasswordResetDto, RegisterResearcherDto, RequestPasswordResetDto } from './dto/account.dto.js';

@Controller('auth')
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('password-reset/request')
  @HttpCode(HttpStatus.ACCEPTED)
  requestReset(@Body() dto: RequestPasswordResetDto, @Ip() ip: string) {
    return this.account.requestPasswordReset(dto.email, ip);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('password-reset/confirm')
  @HttpCode(HttpStatus.OK)
  confirmReset(@Body() dto: ConfirmPasswordResetDto, @Ip() ip: string, @Res({ passthrough: true }) res: Response) {
    // Every session was deleted; drop this browser's cookie too.
    res.clearCookie('caulvyn_session', { path: '/' });
    return this.account.confirmPasswordReset(dto, ip);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(
    @Body() dto: RegisterResearcherDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Ip() ip: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.account.registerResearcher(dto, userAgent, ip);
    res.cookie('caulvyn_session', result.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      expires: new Date(result.expiresAt),
    });
    return result;
  }
}
