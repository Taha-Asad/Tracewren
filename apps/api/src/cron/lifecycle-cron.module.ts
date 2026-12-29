import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { LifecycleCronController } from './lifecycle-cron.controller.js';
import { LifecycleCronService } from './lifecycle-cron.service.js';

@Module({
  imports: [PrismaModule, AuditModule, NotificationsModule],
  controllers: [LifecycleCronController],
  providers: [LifecycleCronService],
})
export class LifecycleCronModule {}
