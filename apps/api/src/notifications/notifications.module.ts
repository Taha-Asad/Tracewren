import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { InboxController } from './inbox.controller.js';
import { InboxService } from './inbox.service.js';
import { SlaAndNotificationsController } from './sla-and-notifications.controller.js';
import { SlaAndNotificationsService } from './sla-and-notifications.service.js';

@Module({
  imports: [PrismaModule, AuditModule, AuthModule],
  controllers: [InboxController, SlaAndNotificationsController],
  providers: [InboxService, SlaAndNotificationsService],
  exports: [SlaAndNotificationsService],
})
export class NotificationsModule {}
