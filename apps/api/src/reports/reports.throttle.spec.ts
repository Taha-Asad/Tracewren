import 'reflect-metadata';
import { describe, it, expect, afterAll, beforeAll, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { APP_GUARD } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';
import { PrismaService } from '../database/prisma.service.js';

/**
 * Exercises the real ThrottlerGuard (audit #80 F2): public guest-intake routes must answer 429
 * once their per-route limit is exhausted. Uses the same APP_GUARD wiring as AppModule.
 */
describe('Guest intake rate limiting (ThrottlerGuard, FR-8.3)', () => {
  let app: INestApplication;
  const service = {
    createSubmissionSession: vi.fn().mockResolvedValue({ submissionSessionToken: 't' }),
    submitReport: vi.fn().mockResolvedValue({ success: true }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }])],
      controllers: [ReportsController],
      providers: [
        { provide: ReportsService, useValue: service },
        { provide: PrismaService, useValue: {} },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
      ],
    })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('allows 5 submission sessions per hour per IP, then returns 429', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await request(app.getHttpServer()).post('/reports/submission-sessions').send({});
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(statuses[5]).toBe(429);
    expect(service.createSubmissionSession).toHaveBeenCalledTimes(5);
  });

  it('limits report submission to 10 per minute per IP', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      statuses.push((await request(app.getHttpServer()).post('/reports/submit').send({})).status);
    }
    expect(statuses.filter((s) => s === 201)).toHaveLength(10);
    expect(statuses[10]).toBe(429);
  });
});
