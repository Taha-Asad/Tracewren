import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { EmailService } from './email.service.js';
import { EmailController } from './email.controller.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [EmailController],
  providers: [EmailService, TenantScopeGuard],
  exports: [EmailService],
})
export class EmailModule {}
