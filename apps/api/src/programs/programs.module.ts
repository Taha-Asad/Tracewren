import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../database/prisma.module.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { ProgramBannerController } from './program-banner.controller.js';
import { ProgramBannerService } from './program-banner.service.js';
import { ProgramsController } from './programs.controller.js';
import { ProgramsService } from './programs.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [ProgramsController, ProgramBannerController],
  providers: [ProgramsService, ProgramBannerService, TenantScopeGuard],
  exports: [ProgramBannerService],
})
export class ProgramsModule {}
