import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentOrganization } from '../auth/decorators/current-org.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { RequireStepUpMfa } from '../auth/decorators/step-up-mfa.decorator.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { ChangeRoleDto, CheckCommitDto, UpdateProgramDto } from './programs.dto.js';
import { ProgramsService } from './programs.service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('v1')
@UseGuards(SessionAuthGuard, TenantScopeGuard)
export class ProgramsController {
  constructor(private readonly programs: ProgramsService) {}

  private caller(req: Request, org: { id: string; slug: string }, userId: string) {
    return { userId, organizationId: org.id, organizationSlug: org.slug, role: (req as any).activeMembership?.role as string | undefined };
  }

  @Patch('programs/:programId')
  @RequireStepUpMfa()
  update(
    @Param('programId', new ParseUUIDPipe()) programId: string,
    @CurrentOrganization() org: { id: string; slug: string },
    @CurrentUser('id') userId: string,
    @Req() req: Request,
    @Body() dto: UpdateProgramDto,
  ) {
    return this.programs.update(this.caller(req, org, userId), programId, dto);
  }

  // FR-1.3c (3): changing what a member may do needs a fresh authenticator check.
  @Patch('defenders/:id/role')
  @RequireStepUpMfa()
  changeRole(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentOrganization() org: { id: string; slug: string },
    @CurrentUser('id') userId: string,
    @Req() req: Request,
    @Body() dto: ChangeRoleDto,
  ) {
    return this.programs.changeRole(this.caller(req, org, userId), id, dto);
  }

  @Get('organizations/:id/github/repositories')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  repositories(@CurrentOrganization() org: { id: string; slug: string }, @CurrentUser('id') userId: string, @Req() req: Request) {
    return this.programs.repositories(this.caller(req, org, userId));
  }

  @Post('organizations/:id/github/verify-commit')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  checkCommit(@CurrentOrganization() org: { id: string; slug: string }, @CurrentUser('id') userId: string, @Req() req: Request, @Body() dto: CheckCommitDto) {
    return this.programs.checkCommit(this.caller(req, org, userId), dto);
  }

  @Get('organizations/:id/github/commits')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  commits(
    @CurrentOrganization() org: { id: string; slug: string },
    @CurrentUser('id') userId: string,
    @Req() req: Request,
    @Query('reportId') reportId?: string,
    @Query('branch') branch?: string,
    @Query('page') page?: string,
  ) {
    if (!reportId || !UUID_RE.test(reportId)) throw new BadRequestException('reportId must be a report id.');
    return this.programs.commits(this.caller(req, org, userId), { reportId, branch: branch?.trim() || undefined, page: Number.parseInt(page ?? '1', 10) || 1 });
  }
}
