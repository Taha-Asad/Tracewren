import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../auth/decorators/public.decorator.js';
import { CurrentOrganization } from '../auth/decorators/current-org.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { StepUpMfaGuard } from '../auth/guards/step-up-mfa.guard.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { CreateSecurityTxtDraftDto, PublishSecurityTxtDto } from './security-txt.dto.js';
import { SecurityTxtService } from './security-txt.service.js';

function activeRole(req: Request): string | undefined {
  return (req as any).activeMembership?.role;
}

@Controller('v1')
export class SecurityTxtController {
  constructor(private readonly securityTxt: SecurityTxtService) {}

  /** Served RFC 9116 manifest, exactly as signed by the organization owner (FR-2.1/2.2). */
  @Public()
  @Get('programs/:slug/security.txt')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @Header('Cache-Control', 'public, max-age=300')
  getProgramSecurityTxt(@Param('slug') slug: string) {
    return this.securityTxt.getPublicManifestText(slug);
  }

  /** Public verification bundle: signed text, signer key and fingerprint, server re-check result (FR-2.3). */
  @Public()
  @Get('public/programs/:slug/security-txt')
  @Header('Cache-Control', 'no-store')
  getPublicVerification(@Param('slug') slug: string) {
    return this.securityTxt.getPublicRecord(slug);
  }

  @UseGuards(SessionAuthGuard, TenantScopeGuard)
  @Get('programs/:programId/security-txt')
  getStatus(
    @Param('programId', new ParseUUIDPipe()) programId: string,
    @CurrentOrganization('id') organizationId: string,
  ) {
    return this.securityTxt.getStatus({ organizationId, programId });
  }

  @UseGuards(SessionAuthGuard, TenantScopeGuard)
  @Post('programs/:programId/security-txt/draft')
  @HttpCode(HttpStatus.OK)
  createDraft(
    @Param('programId', new ParseUUIDPipe()) programId: string,
    @CurrentOrganization('id') organizationId: string,
    @Body() dto: CreateSecurityTxtDraftDto,
    @Req() req: Request,
  ) {
    return this.securityTxt.buildDraft({
      organizationId,
      role: activeRole(req),
      programId,
      expiresInDays: dto.expiresInDays,
    });
  }

  @UseGuards(SessionAuthGuard, TenantScopeGuard, StepUpMfaGuard)
  @Post('programs/:programId/security-txt')
  @HttpCode(HttpStatus.OK)
  publish(
    @Param('programId', new ParseUUIDPipe()) programId: string,
    @CurrentOrganization('id') organizationId: string,
    @CurrentOrganization('slug') organizationSlug: string,
    @CurrentUser('id') userId: string,
    @Body() dto: PublishSecurityTxtDto,
    @Req() req: Request,
  ) {
    return this.securityTxt.publish({
      organizationId,
      organizationSlug,
      userId,
      role: activeRole(req),
      programId,
      signedManifest: dto.signedManifest,
    });
  }
}
