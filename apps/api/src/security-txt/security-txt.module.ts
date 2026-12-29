import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { SecurityTxtController } from './security-txt.controller.js';
import { SecurityTxtService } from './security-txt.service.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [SecurityTxtController],
  providers: [SecurityTxtService, TenantScopeGuard],
})
export class SecurityTxtModule {}
