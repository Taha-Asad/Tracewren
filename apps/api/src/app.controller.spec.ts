import { Test, TestingModule } from '@nestjs/testing';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaService } from './database/prisma.service.js';
import { AuditService } from './audit/audit.service.js';

describe('AppController', () => {
  let appController: AppController;

  const mockPrismaService = {
    program: {
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockImplementation((args) => Promise.resolve(args.data)),
    },
    organization: {
      findFirst: vi.fn().mockResolvedValue({ id: 'org-test-uuid' }),
    },
  };

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        { provide: PrismaService, useValue: mockPrismaService },
        { provide: AuditService, useValue: { appendEvent: vi.fn().mockResolvedValue({}) } },
      ],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });

    it('serves its own security.txt from settings only, and none when no contact is set', () => {
      const saved = { ...process.env };
      process.env.APP_URL = 'https://tracker.example';
      delete process.env.SECURITY_CONTACT_EMAIL;
      expect(() => appController.getWellKnownSecurityTxt()).toThrow('No security contact');
      process.env.SECURITY_CONTACT_EMAIL = 'a@b.com\nPolicy: https://evil.example';
      expect(() => appController.getWellKnownSecurityTxt()).toThrow('No security contact');
      process.env.SECURITY_CONTACT_EMAIL = 'security@tracker.example';
      const txt = appController.getWellKnownSecurityTxt();
      expect(txt).toContain('Contact: mailto:security@tracker.example\n');
      expect(txt).toContain('Canonical: https://tracker.example/.well-known/security.txt\n');
      expect(txt).not.toMatch(/caulvyn/i);
      process.env = saved;
    });
  });
});
