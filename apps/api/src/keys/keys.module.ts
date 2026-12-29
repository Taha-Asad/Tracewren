import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { KeysService } from './keys.service.js';
import { KeyLifecycleService } from './key-lifecycle.service.js';
import { KeysController } from './keys.controller.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';

@Module({
  imports: [PrismaModule, AuthModule, AuditModule],
  controllers: [KeysController],
  providers: [KeysService, KeyLifecycleService, TenantScopeGuard],
  exports: [KeysService, KeyLifecycleService],
})
export class KeysModule {}
