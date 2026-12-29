import { Module } from '@nestjs/common';
import { ReportsService } from './reports.service.js';
import { ReportsController } from './reports.controller.js';
import { SubmissionSessionsController } from './submission-sessions.controller.js';
import { GuestReportsService } from './guest-reports.service.js';
import { GuestReportsController } from './guest-reports.controller.js';
import { ReportsV1Controller } from './reports-v1.controller.js';
import { HunterReportsController } from './hunter-reports.controller.js';
import { PrismaModule } from '../database/prisma.module.js';
import { CvssModule } from '../cvss/cvss.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';

@Module({
  imports: [PrismaModule, CvssModule, AuditModule],
  controllers: [
    ReportsController,
    ReportsV1Controller,
    HunterReportsController,
    SubmissionSessionsController,
    GuestReportsController,
  ],
  providers: [ReportsService, GuestReportsService, TenantScopeGuard],
  exports: [ReportsService, GuestReportsService],
})
export class ReportsModule {}
