import { describe, it, expect, vi, afterEach } from 'vitest';
import { Test } from '@nestjs/testing';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { CvssModule } from './cvss/cvss.module.js';
import { EmailModule } from './email/email.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { PrismaService } from './database/prisma.service.js';

describe('NestJS Modules & main.ts bootstrap', () => {
  const originalPort = process.env.PORT;
  const originalFrontendUrl = process.env.FRONTEND_URL;

  afterEach(() => {
    process.env.PORT = originalPort;
    process.env.FRONTEND_URL = originalFrontendUrl;
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('compiles AppModule, CvssModule, EmailModule, and ReportsModule', async () => {
    const mockPrisma = {
      $connect: vi.fn(),
      $disconnect: vi.fn(),
    };

    const appMod = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(mockPrisma)
      .compile();

    expect(appMod.get(AppModule)).toBeDefined();
    expect(appMod.get(CvssModule)).toBeDefined();
    expect(appMod.get(EmailModule)).toBeDefined();
    expect(appMod.get(ReportsModule)).toBeDefined();
  });

  it('executes main.ts bootstrap with default and custom PORT/FRONTEND_URL', async () => {
    const fakeApp = {
      use: vi.fn(),
      useGlobalFilters: vi.fn(),
      setGlobalPrefix: vi.fn(),
      useGlobalPipes: vi.fn(),
      enableCors: vi.fn(),
      listen: vi.fn().mockResolvedValue(undefined),
    };
    const createSpy = vi.spyOn(NestFactory, 'create').mockResolvedValue(fakeApp as any);

    delete process.env.PORT;
    delete process.env.FRONTEND_URL;
    await import('./main.js');
    expect(createSpy).toHaveBeenCalledOnce();
    expect(fakeApp.use).toHaveBeenCalledOnce();
    // The database exception filter is an APP_FILTER provider in AppModule, so tests that build the module get it too.
    expect(fakeApp.useGlobalFilters).not.toHaveBeenCalled();
    expect(fakeApp.setGlobalPrefix).toHaveBeenCalledWith('api', { exclude: ['.well-known/(.*)'] });
    expect(fakeApp.useGlobalPipes).toHaveBeenCalledOnce();
    expect(fakeApp.enableCors).toHaveBeenCalledOnce();
    expect(fakeApp.listen).toHaveBeenCalledWith(3001, '0.0.0.0');

    vi.resetModules();
    vi.spyOn(NestFactory, 'create').mockResolvedValue(fakeApp as any);
    process.env.PORT = '4040';
    process.env.FRONTEND_URL = 'https://caulvyn.example';
    await import('./main.js');
    expect(fakeApp.listen).toHaveBeenLastCalledWith(4040, '0.0.0.0');
  });
});
