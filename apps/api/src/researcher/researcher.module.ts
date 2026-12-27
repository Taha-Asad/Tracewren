import { Module } from '@nestjs/common';
import { AttachmentsModule } from '../attachments/attachments.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../database/prisma.module.js';
import { KeysModule } from '../keys/keys.module.js';
import { ProgramsModule } from '../programs/programs.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { CreditController } from './credit.controller.js';
import { GuestAttachmentsController } from './guest-attachments.controller.js';
import { ResearcherController } from './researcher.controller.js';
import { ResearcherService } from './researcher.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule, KeysModule, ReportsModule, AttachmentsModule, ProgramsModule],
  controllers: [ResearcherController, GuestAttachmentsController, CreditController],
  providers: [ResearcherService, TenantScopeGuard],
})
export class ResearcherModule {}
