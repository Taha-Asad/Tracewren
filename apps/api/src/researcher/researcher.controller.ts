import { Body, Controller, Get, Header, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Req, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ActorType } from '@prisma/client';
import type { Request, Response } from 'express';
import { AttachmentsService } from '../attachments/attachments.service.js';
import { CommitAttachmentDto, ReserveAttachmentUploadDto } from '../attachments/dto/attachment.dto.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { SessionAuthGuard, extractSessionToken } from '../auth/guards/session-auth.guard.js';
import { sendBanner } from '../programs/program-banner.controller.js';
import { ProgramBannerService } from '../programs/program-banner.service.js';
import { HunterReportActionDto } from '../reports/dto/guest-mutation.dto.js';
import { ResearcherService } from './researcher.service.js';

function tokenOf(req: Request): string {
  const token = extractSessionToken(req);
  if (!token) throw new UnauthorizedException('An active session is required.');
  return token;
}

/** The signed-in researcher's own reports, files and invited programs. The list itself is in HunterReportsController. */
@Controller('v1/hunter')
@UseGuards(SessionAuthGuard)
export class ResearcherController {
  constructor(
    private readonly researcher: ResearcherService,
    private readonly attachments: AttachmentsService,
    private readonly banners: ProgramBannerService,
  ) {}

  @Get('reports/:id')
  getReport(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser('id') userId: string, @Req() req: Request) {
    return this.researcher.getReport(userId, tokenOf(req), id);
  }

  @Post('reports/:id/actions')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  act(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser('id') userId: string, @Req() req: Request, @Body() dto: HunterReportActionDto) {
    return this.researcher.act(userId, tokenOf(req), id, dto);
  }

  @Get('reports/:id/keyring')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  getReportKeyring(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser('id') userId: string, @Req() req: Request) {
    return this.researcher.getReportKeyring(userId, tokenOf(req), id);
  }

  @Get('reports/:id/attachments')
  async listFiles(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser('id') userId: string, @Req() req: Request) {
    const ctx = await this.researcher.context(userId, tokenOf(req), id);
    return this.attachments.listAttachments(ctx.organizationId, id, null, undefined, { type: ActorType.HUNTER, userId });
  }

  @Post('reports/:id/attachments/reserve')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async reserveFile(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser('id') userId: string, @Req() req: Request, @Body() dto: ReserveAttachmentUploadDto) {
    const ctx = await this.researcher.context(userId, tokenOf(req), id);
    return this.attachments.reserveUpload(ctx.organizationId, id, null, undefined, dto, { type: ActorType.HUNTER, userId });
  }

  @Post('reports/:id/attachments/commit')
  async commitFile(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser('id') userId: string, @Req() req: Request, @Body() dto: CommitAttachmentDto) {
    const ctx = await this.researcher.context(userId, tokenOf(req), id);
    return this.attachments.commitAttachment(ctx.organizationId, id, null, undefined, dto, { type: ActorType.HUNTER, userId });
  }

  @Get('programs')
  listPrograms(@CurrentUser('id') userId: string) {
    return this.researcher.listPrograms(userId);
  }

  @Get('programs/:slug')
  getProgram(@Param('slug') slug: string, @CurrentUser('id') userId: string) {
    return this.researcher.getProgram(userId, slug);
  }

  @Get('programs/:slug/banner')
  async getBanner(@Param('slug') slug: string, @CurrentUser('id') userId: string, @Res({ passthrough: true }) res: Response) {
    const program = await this.researcher.getProgram(userId, slug);
    return sendBanner(res, await this.banners.read(program.organizationId, program.id), 'private');
  }

  @Get('programs/:slug/keyring')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  getKeyring(@Param('slug') slug: string, @CurrentUser('id') userId: string) {
    return this.researcher.getKeyring(userId, slug);
  }
}
