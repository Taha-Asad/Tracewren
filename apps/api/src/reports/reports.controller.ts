import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { ReportsService } from './reports.service.js';
import { SubmitReportDto } from './dto/submit-report.dto.js';
import { CreateSubmissionSessionDto } from './dto/create-submission-session.dto.js';
import { TransitionReportStateDto } from './dto/transition-report-state.dto.js';
import { AssessCvssDto } from './dto/assess-cvss.dto.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { CurrentOrganization } from '../auth/decorators/current-org.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';

@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  /**
   * Public Intake Endpoint (FR-3.5a / BYP-003): Validates Turnstile once outside DB transactions
   * and issues a 30-minute single-use SubmissionSession token.
   */
  @Public()
  // FR-8.3: <= 5 submission sessions per hour per IP (was 15/minute, a spec deviation).
  @Throttle({ default: { limit: 5, ttl: 3_600_000 } })
  @Post('submission-sessions')
  @HttpCode(HttpStatus.CREATED)
  async createSubmissionSession(@Req() req: Request, @Body() dto: CreateSubmissionSessionDto) {
    return this.reportsService.createSubmissionSession(dto, req?.ip);
  }

  /**
   * Public / Authenticated Endpoint (UC-01 / BYP-003): Submits an encrypted vulnerability report
   * enforcing SubmissionSession consumption, CoI checks, OpenPGP v6 recipient verification, and CVSS.
   */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('submit')
  @HttpCode(HttpStatus.CREATED)
  async submitReport(@Body() dto: SubmitReportDto, @Req() req?: Request) {
    const authHeader = typeof req?.headers?.authorization === 'string' ? req.headers.authorization : '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    const cookieToken = typeof req?.cookies?.caulvyn_session === 'string' ? req.cookies.caulvyn_session : undefined;
    return this.reportsService.submitReport(dto, bearer || cookieToken);
  }

  /**
   * Authenticated Tenant Endpoint (FR-7.1–FR-7.6): Transitions report through the 15-state FSM
   * with optimistic state_version concurrency and hash-chained audit logging.
   */
  @UseGuards(SessionAuthGuard, TenantScopeGuard)
  @Patch(':id/state')
  @HttpCode(HttpStatus.OK)
  async transitionState(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentOrganization('id') organizationId: string,
    @CurrentOrganization('slug') organizationSlug: string,
    @CurrentUser('id') userId: string,
    @Req() req: Request,
    @Body() dto: TransitionReportStateDto,
  ) {
    const role = (req as any).activeMembership?.role;
    const mfaVerifiedAt = (req as any).session?.mfaVerifiedAt;
    return this.reportsService.transitionReportState(
      id,
      organizationId,
      organizationSlug,
      { userId, role, mfaVerifiedAt },
      dto,
    );
  }

  /**
   * Authenticated Tenant Endpoint (FR-4.4): Authoritatively recalculates CVSS 3.1 score,
   * appends CvssAssessmentHistory (Class B explanation + optional Class C notes), and logs audit.
   */
  @UseGuards(SessionAuthGuard, TenantScopeGuard)
  @Post(':id/cvss')
  @HttpCode(HttpStatus.OK)
  async assessCvss(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentOrganization('id') organizationId: string,
    @CurrentOrganization('slug') organizationSlug: string,
    @CurrentUser('id') userId: string,
    @Req() req: Request,
    @Body() dto: AssessCvssDto,
  ) {
    const role = (req as any).activeMembership?.role;
    return this.reportsService.assessCvss(id, organizationId, organizationSlug, userId, dto, role);
  }
}
