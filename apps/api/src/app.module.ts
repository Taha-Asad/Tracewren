import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { GithubOutageFilter } from './crypto/github-outage.filter.js';
import { PrismaExceptionFilter } from './database/prisma-exception.filter.js';
import { QuotaModule } from './quota/quota.module.js';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaModule } from './database/prisma.module.js';
import { PrismaService } from './database/prisma.service.js';
import { PgThrottlerStorage } from './database/pg-throttler.storage.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { CvssModule } from './cvss/cvss.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { EmailModule } from './email/email.module.js';
import { AccountModule } from './account/account.module.js';
import { KeysModule } from './keys/keys.module.js';
import { AttachmentsModule } from './attachments/attachments.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { SecurityTxtModule } from './security-txt/security-txt.module.js';
import { LifecycleCronModule } from './cron/lifecycle-cron.module.js';
import { LiveModule } from './live/live.module.js';
import { ResearcherModule } from './researcher/researcher.module.js';
import { InvitationsModule } from './invitations/invitations.module.js';
import { ProgramsModule } from './programs/programs.module.js';
import { TenantScopeGuard } from './tenant-scope.guard.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRootAsync({
      imports: [PrismaModule],
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => ({
        throttlers: [
          {
            ttl: 60_000,
            limit: 120,
          },
        ],
        storage: new PgThrottlerStorage(prisma),
      }),
    }),
    PrismaModule,
    AuditModule,
    AuthModule,
    CvssModule,
    ReportsModule,
    EmailModule,
    AccountModule,
    KeysModule,
    AttachmentsModule,
    QuotaModule,
    NotificationsModule,
    SecurityTxtModule,
    LifecycleCronModule,
    LiveModule,
    ResearcherModule,
    InvitationsModule,
    ProgramsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    TenantScopeGuard,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    { provide: APP_FILTER, useClass: PrismaExceptionFilter },
    { provide: APP_FILTER, useClass: GithubOutageFilter },
  ],
})
export class AppModule {}
