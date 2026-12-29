import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { QuotaController } from './quota.controller.js';
import { QuotaService } from './quota.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [QuotaController],
  providers: [QuotaService, TenantScopeGuard],
})
export class QuotaModule {}
