import { Controller, Delete, Get, Param, ParseUUIDPipe, Put, Req, Res, StreamableFile, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentOrganization } from '../auth/decorators/current-org.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { RequireStepUpMfa } from '../auth/decorators/step-up-mfa.decorator.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { readBanner } from './banner-image.js';
import { ProgramBannerService, type StoredBanner } from './program-banner.service.js';

/** The picture and nothing else: it cannot be read as a page or run anything. */
export function sendBanner(res: Response, banner: StoredBanner, cache: 'public' | 'private'): StreamableFile {
  res.set({ 'Cache-Control': `${cache}, max-age=3600`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" });
  return new StreamableFile(banner.bytes, { type: banner.contentType, length: banner.bytes.length });
}

@Controller('v1')
@UseGuards(SessionAuthGuard, TenantScopeGuard)
export class ProgramBannerController {
  constructor(private readonly banners: ProgramBannerService) {}

  private caller(req: Request, org: { id: string; slug: string }, userId: string) {
    return { userId, organizationId: org.id, organizationSlug: org.slug, role: (req as any).activeMembership?.role as string | undefined };
  }

  @Public()
  @Get('public/programs/:slug/banner')
  async publicBanner(@Param('slug') slug: string, @Res({ passthrough: true }) res: Response) {
    return sendBanner(res, await this.banners.readPublic(slug), 'public');
  }

  @Get('programs/:programId/banner')
  async banner(@Param('programId', new ParseUUIDPipe()) programId: string, @CurrentOrganization('id') orgId: string, @Res({ passthrough: true }) res: Response) {
    return sendBanner(res, await this.banners.read(orgId, programId), 'private');
  }

  // The body is the picture itself. It is read here, after the guards, so nobody else's upload is ever taken in.
  @Put('programs/:programId/banner')
  @RequireStepUpMfa()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async set(@Param('programId', new ParseUUIDPipe()) programId: string, @CurrentOrganization() org: { id: string; slug: string }, @CurrentUser('id') userId: string, @Req() req: Request) {
    return this.banners.change(this.caller(req, org, userId), programId, await readBanner(req));
  }

  @Delete('programs/:programId/banner')
  @RequireStepUpMfa()
  remove(@Param('programId', new ParseUUIDPipe()) programId: string, @CurrentOrganization() org: { id: string; slug: string }, @CurrentUser('id') userId: string, @Req() req: Request) {
    return this.banners.change(this.caller(req, org, userId), programId, null);
  }
}
