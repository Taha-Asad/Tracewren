import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { CurrentOrganization } from '../auth/decorators/current-org.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { AttachmentsService } from './attachments.service.js';
import { CommitAttachmentDto, TeamReserveAttachmentDto } from './dto/attachment.dto.js';

@Controller('v1/reports/:id/attachments')
@UseGuards(SessionAuthGuard, TenantScopeGuard)
export class AttachmentsController {
  constructor(private readonly attachmentsService: AttachmentsService) {}

  @Post('reserve')
  @HttpCode(HttpStatus.CREATED)
  reserveUpload(
    @Param('id', new ParseUUIDPipe()) reportId: string,
    @CurrentOrganization('id') orgId: string,
    @CurrentUser('id') userId: string,
    @Req() req: Request,
    @Body() dto: TeamReserveAttachmentDto,
  ) {
    const role = (req as any).activeMembership?.role;
    return this.attachmentsService.reserveUpload(orgId, reportId, userId, role, dto);
  }

  @Post('commit')
  @HttpCode(HttpStatus.CREATED)
  commitAttachment(
    @Param('id', new ParseUUIDPipe()) reportId: string,
    @CurrentOrganization('id') orgId: string,
    @CurrentUser('id') userId: string,
    @Req() req: Request,
    @Body() dto: CommitAttachmentDto,
  ) {
    const role = (req as any).activeMembership?.role;
    return this.attachmentsService.commitAttachment(orgId, reportId, userId, role, dto);
  }

  @Get()
  listAttachments(
    @Param('id', new ParseUUIDPipe()) reportId: string,
    @CurrentOrganization('id') orgId: string,
    @CurrentUser('id') userId: string,
    @Req() req: Request,
  ) {
    const role = (req as any).activeMembership?.role;
    return this.attachmentsService.listAttachments(orgId, reportId, userId, role);
  }
}
