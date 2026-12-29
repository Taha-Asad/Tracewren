import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { ReportsService } from './reports.service.js';
import { AssessCvssDto } from './dto/assess-cvss.dto.js';
import { TransitionReportStateDto } from './dto/transition-report-state.dto.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { CurrentOrganization } from '../auth/decorators/current-org.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';

/**
 * SRS-named report routes (FR-1.2b `GET /api/v1/reports/{id}`, Fig. 4.4 `PATCH /api/v1/reports/{id}/state`),
 * which the workspace calls. TenantScopeGuard resolves the organization from the report id when no
 * scope is supplied and refuses reports outside the caller's active memberships.
 */
@Controller('v1/reports')
export class ReportsV1Controller {
  constructor(private readonly reportsService: ReportsService) {}

  @UseGuards(SessionAuthGuard, TenantScopeGuard)
  @Get(':id')
  async getReport(@Param('id', new ParseUUIDPipe()) id: string, @CurrentOrganization('id') organizationId: string) {
    return this.reportsService.getReportById(id, organizationId);
  }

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
    return this.reportsService.transitionReportState(id, organizationId, organizationSlug, { userId, role, mfaVerifiedAt }, dto);
  }

  /** FR-4.4: recalculates the score on the server and records it with its explanation. */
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
