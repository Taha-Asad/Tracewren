import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../database/prisma.module.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { ProgramsController } from './programs.controller.js';
import { ProgramsService } from './programs.service.js';

@Module({ imports: [PrismaModule, AuthModule, AuditModule], controllers: [ProgramsController], providers: [ProgramsService, TenantScopeGuard] })
export class ProgramsModule {}
