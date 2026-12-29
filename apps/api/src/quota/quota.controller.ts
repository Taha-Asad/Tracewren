import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Req, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../auth/decorators/public.decorator.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { CurrentOrganization } from '../auth/decorators/current-org.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { PHYSICAL_DB_WARN_BYTES, QuotaService } from './quota.service.js';

@Controller('v1')
export class QuotaController {
  constructor(private readonly quota: QuotaService) {}

  /** Tenant usage and dashboard warnings (FR-8.4). The guard scopes :id to the caller's active membership. */
  @UseGuards(SessionAuthGuard, TenantScopeGuard)
  @Get('organizations/:id/quota')
  getUsage(@Param('id', new ParseUUIDPipe()) _id: string, @CurrentOrganization('id') organizationId: string) {
    return this.quota.getUsage(organizationId);
  }

  /** MFA-verified ORG_OWNER emergency reserve grant, +1 MiB per call (SRS Section 2.6). */
  @UseGuards(SessionAuthGuard, TenantScopeGuard)
  @Patch('admin/organizations/:id/quota')
  @HttpCode(HttpStatus.OK)
  grantEmergencyReserve(
    @Param('id', new ParseUUIDPipe()) _id: string,
    @CurrentOrganization('id') organizationId: string,
    @CurrentOrganization('slug') organizationSlug: string,
    @CurrentUser('id') userId: string,
    @Req() req: Request,
  ) {
    const role = (req as any).activeMembership?.role;
    const mfaVerifiedAt = (req as any).session?.mfaVerifiedAt;
    return this.quota.grantEmergencyReserve(organizationId, organizationSlug, { userId, role, mfaVerifiedAt });
  }

  /** Liveness plus physical database size; warns from 400 MiB (Section 2.6 Bucket C). No tenant data. */
  @Public()
  @SkipThrottle()
  @Get('health')
  async health() {
    const bytes = await this.quota.getPhysicalDatabaseBytes();
    return { status: 'ok', database: { physicalBytes: String(bytes), warning: bytes >= PHYSICAL_DB_WARN_BYTES ? 'PHYSICAL_DB_400_MIB' : null } };
  }
}
