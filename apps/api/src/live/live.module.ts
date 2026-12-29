import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../database/prisma.module.js';
import { LiveController } from './live.controller.js';

@Module({ imports: [PrismaModule, AuthModule], controllers: [LiveController] })
export class LiveModule {}
