import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { SessionAuthGuard } from './guards/session-auth.guard.js';
import { RolesGuard } from './guards/roles.guard.js';
import { ProgramRolesGuard } from './guards/program-roles.guard.js';
import { StepUpMfaGuard } from './guards/step-up-mfa.guard.js';

@Module({
  imports: [PrismaModule, AuditModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionAuthGuard,
    RolesGuard,
    ProgramRolesGuard,
    StepUpMfaGuard,
  ],
  exports: [
    AuthService,
    SessionAuthGuard,
    RolesGuard,
    ProgramRolesGuard,
    StepUpMfaGuard,
  ],
})
export class AuthModule {}
