import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { AttachmentsController } from './attachments.controller.js';
import { AttachmentsService } from './attachments.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [AttachmentsController],
  providers: [AttachmentsService, TenantScopeGuard],
  exports: [AttachmentsService],
})
export class AttachmentsModule {}
