import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { extractSessionToken } from '../auth/guards/session-auth.guard.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { CreateSubmissionSessionDto } from './dto/create-submission-session.dto.js';
import { ReportsService } from './reports.service.js';

@Controller('v1/submission-sessions')
export class SubmissionSessionsController {
  constructor(private readonly reportsService: ReportsService) {}

  /**
   * Public Intake Endpoint (FR-3.5a / BYP-003): Validates Cloudflare Turnstile once
   * outside any database transaction and mints a 30-minute single-use SubmissionSession.
   */
  @Public()
  // FR-8.3: <= 5 submission sessions per hour per IP.
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@Req() req: Request, @Body() dto: CreateSubmissionSessionDto) {
    return this.reportsService.createSubmissionSession(dto, req.ip, extractSessionToken(req) ?? undefined);
  }
}
