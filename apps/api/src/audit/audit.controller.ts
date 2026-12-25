import { BadRequestException, Controller, Get, Param, ParseUUIDPipe, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { AuditService } from './audit.service.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { CurrentOrganization } from '../auth/decorators/current-org.decorator.js';

@Controller('v1/audit')
@UseGuards(SessionAuthGuard, TenantScopeGuard)
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  /** Public Endpoint (FR-8.5d): Publishes active and rotated Ed25519 checkpoint public keys. */
  @Public()
  @Get('checkpoint-keys')
  getCheckpointKeys() {
    return this.auditService.getCheckpointKeys();
  }

  /** Authenticated Tenant Endpoint: Lists recent audit ledger events (without internal salts). */
  @Get('events')
  async listEvents(
    @CurrentOrganization('id') orgId: string,
    @CurrentUser('id') userId: string,
    @Query('limit') limit?: string,
    @Query('reportId') reportId?: string,
  ) {
    const parsed = limit ? parseInt(limit, 10) : 50;
    const clamped = Number.isNaN(parsed) ? 50 : Math.min(Math.max(parsed, 1), 100);
    if (reportId !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reportId)) {
      throw new BadRequestException('reportId must be a report UUID.');
    }
    // The organization filter stays: another tenant's report id simply returns no rows (FORCE RLS as well).
    return this.auditService.listAuditEvents(orgId, userId, clamped, reportId);
  }

  /** FR-7.7: downloads a closed report's certificate. The asset and the commit can be left out. */
  @Get('reports/:id/closure-export')
  exportClosure(
    @Param('id', new ParseUUIDPipe()) reportId: string,
    @CurrentOrganization('id') orgId: string,
    @CurrentUser('id') userId: string,
    @Req() req: Request,
    @Query('redact') redact?: string,
  ) {
    const hidden = new Set((redact ?? '').split(','));
    const role = (req as any).activeMembership?.role;
    return this.auditService.exportClosure(orgId, reportId, { userId, role }, { redactAsset: hidden.has('asset'), redactCommit: hidden.has('commit') });
  }

  /** Authenticated Tenant Endpoint (SCR-12): Verifies hash-chain continuity and Ed25519 signatures. */
  @Get('verify')
  async verifyChain(
    @CurrentOrganization('id') orgId: string,
    @CurrentOrganization('slug') orgSlug: string,
  ) {
    return this.auditService.verifyOrganizationChain(orgId, orgSlug);
  }
}
