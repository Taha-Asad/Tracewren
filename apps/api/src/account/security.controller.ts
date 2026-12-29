import { Body, Controller, Delete, Get, HttpCode, HttpStatus, NotFoundException, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { RequireStepUpMfa } from '../auth/decorators/step-up-mfa.decorator.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { ReplaceAuthenticatorDto } from './dto/security.dto.js';
import { LEGAL_DOCUMENTS, readLegalDocument, type LegalSlug } from './legal.js';
import { SecurityService } from './security.service.js';

const sessionIdOf = (req: Request) => (req as unknown as { session: { id: string } }).session.id;

@Controller('auth')
@UseGuards(SessionAuthGuard)
export class SecurityController {
  constructor(private readonly security: SecurityService) {}

  @Get('sessions')
  sessions(@CurrentUser('id') userId: string, @Req() req: Request) {
    return this.security.listSessions(userId, sessionIdOf(req));
  }

  @Delete('sessions/others')
  endOthers(@CurrentUser('id') userId: string, @Req() req: Request) {
    return this.security.endOtherSessions(userId, sessionIdOf(req));
  }

  @Delete('sessions/:id')
  endSession(@CurrentUser('id') userId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.security.endSession(userId, id);
  }

  @Get('recovery-codes')
  codes(@CurrentUser('id') userId: string) {
    return this.security.recoveryCodeStatus(userId);
  }

  @Post('recovery-codes')
  @RequireStepUpMfa()
  @HttpCode(HttpStatus.OK)
  createCodes(@CurrentUser('id') userId: string) {
    return this.security.createRecoveryCodes(userId);
  }

  @Post('mfa/replace')
  @HttpCode(HttpStatus.OK)
  replace(@CurrentUser('id') userId: string, @Req() req: Request, @Body() dto: ReplaceAuthenticatorDto) {
    return this.security.replaceAuthenticator(userId, sessionIdOf(req), dto);
  }
}

@Public()
@Controller('v1/public/legal')
export class LegalController {
  /** Versions in force, so a sign-up form knows what to ask for. Null means not published yet. */
  @Get()
  versions() {
    return { terms: readLegalDocument('terms')?.version ?? null, privacy: readLegalDocument('privacy')?.version ?? null };
  }

  @Get(':doc')
  read(@Param('doc') doc: string) {
    const found = Object.hasOwn(LEGAL_DOCUMENTS, doc) ? readLegalDocument(doc as LegalSlug) : null;
    if (!found) throw new NotFoundException('This document has not been published yet.');
    return { version: found.version, markdown: found.markdown, sha256: found.sha256 };
  }
}
