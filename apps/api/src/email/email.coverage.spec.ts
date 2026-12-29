import 'reflect-metadata';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ForbiddenException, InternalServerErrorException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import nodemailer from 'nodemailer';
import { EmailController } from './email.controller.js';
import { EmailService } from './email.service.js';
import { SendInvitationDto } from './dto/send-invitation.dto.js';

describe('Email service, controller & DTO full line coverage', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('covers EmailController.getOutbox default and non-numeric limit branches', async () => {
    const emailService = {
      sendProgramInvitation: vi.fn(),
      getOutboxMessages: vi.fn().mockResolvedValue([]),
    };
    const controller = new EmailController(emailService as any);

    await controller.getOutbox('u-1', 'org-1', undefined);
    expect(emailService.getOutboxMessages).toHaveBeenCalledWith(20, 'u-1', 'org-1');

    await controller.getOutbox('u-1', 'org-1', 'not-a-number');
    expect(emailService.getOutboxMessages).toHaveBeenLastCalledWith(20, 'u-1', 'org-1');

    await controller.getOutbox('u-1', 'org-1', '10');
    expect(emailService.getOutboxMessages).toHaveBeenLastCalledWith(10, 'u-1', 'org-1');
  });

  it('covers sendProgramInvitation directAccepted flow, all defender roles, error catches, and rejection paths', async () => {
    const prisma: any = {
      userMembership: {
        findFirst: vi.fn().mockResolvedValue({ userId: 'u-admin', role: 'ORG_OWNER', status: 'ACTIVE' }),
        upsert: vi.fn().mockResolvedValue({}),
      },
      program: {
        findFirst: vi.fn().mockResolvedValue({ id: 'p-1', organizationId: 'org-1', name: 'Core', slug: 'core' }),
      },
      user: {
        findUnique: vi.fn().mockResolvedValue({ id: 'u-existing', email: 'dev@acme.com' }),
      },
      programDefender: {
        upsert: vi.fn().mockResolvedValue({}),
      },
      programInvitation: {
        create: vi.fn().mockResolvedValue({}),
      },
      notificationOutbox: {
        create: vi.fn().mockResolvedValue({}),
      },
    };
    prisma.withTenantContext = vi.fn(async (_orgId: string, fn: (tx: any) => Promise<any>) => fn(prisma));

    delete process.env.EMAIL_HOST;
    delete process.env.SMTP_HOST;
    const service = new EmailService(prisma);

    // Mismatched/missing orgId
    await expect(
      service.sendProgramInvitation(
        { email: 'a@b.com', role: 'TRIAGER', programName: 'Core', organizationId: 'org-2' },
        'u-admin',
        'org-1',
      ),
    ).rejects.toThrow(ForbiddenException);

    // Program belonging to a DIFFERENT org MUST throw ForbiddenException (regression: never swallowed)
    prisma.program.findFirst.mockResolvedValueOnce({ id: 'p-bad', organizationId: 'org-other' });
    await expect(
      service.sendProgramInvitation({ email: 'a@b.com', role: 'TRIAGER', programName: 'Core' }, 'u-admin', 'org-1'),
    ).rejects.toThrow(ForbiddenException);

    // Program not found in active org -> rejected with ForbiddenException
    prisma.program.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.sendProgramInvitation({ email: 'a@b.com', role: 'TRIAGER', programName: 'Missing' }, 'u-admin', 'org-1'),
    ).rejects.toThrow(ForbiddenException);

    // Program lookup DB error -> rejected with ForbiddenException
    prisma.program.findFirst.mockRejectedValueOnce(new Error('lookup err'));
    await expect(
      service.sendProgramInvitation({ email: 'a@b.com', role: 'TRIAGER', programName: 'Core' }, 'u-admin', 'org-1'),
    ).rejects.toThrow(ForbiddenException);

    // Existing ORG_OWNER must NOT be downgraded to ORG_DEFENDER on upsert
    prisma.userMembership.findUnique = vi.fn().mockResolvedValueOnce({ role: 'ORG_OWNER', status: 'ACTIVE' });
    const ownerRes = await service.sendProgramInvitation(
      { email: 'dev@acme.com', role: 'TRIAGER', programName: 'Core', programSlug: 'core' },
      'u-admin',
      'org-1',
    );
    expect(ownerRes.directAccepted).toBe(true);
    expect(prisma.userMembership.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { role: 'ORG_OWNER', status: 'ACTIVE' } }),
    );

    // Existing user directAccepted across all 4 defender role mappings
    for (const role of ['LEAD_TRIAGER', 'REVIEWER', 'REMEDIATOR', 'TRIAGER']) {
      const res = await service.sendProgramInvitation(
        { email: 'dev@acme.com', role, programName: 'Core', programSlug: 'core' },
        'u-admin',
        'org-1',
      );
      expect(res.directAccepted).toBe(true);
      expect(res.message).toContain('existing defender');
    }

    // Auto-link lookup errors still allow normal invite persistence, while ProgramInvitation & NotificationOutbox DB errors fail closed (BYP-018)
    prisma.user.findUnique.mockRejectedValueOnce(new Error('user lookup err'));
    const fallbackRes = await service.sendProgramInvitation(
      { email: 'new@acme.com', role: 'TRIAGER', programName: 'Core' },
      'u-admin',
      'org-1',
    );
    expect(fallbackRes.success).toBe(true);
    expect(fallbackRes.directAccepted).toBe(false);

    prisma.programInvitation.create.mockRejectedValueOnce(new Error('inv save err'));
    await expect(
      service.sendProgramInvitation({ email: 'new2@acme.com', role: 'TRIAGER', programName: 'Core' }, 'u-admin', 'org-1'),
    ).rejects.toThrow('inv save err');

    prisma.notificationOutbox.create.mockRejectedValueOnce(new Error('outbox save err'));
    await expect(
      service.sendProgramInvitation({ email: 'new3@acme.com', role: 'TRIAGER', programName: 'Core' }, 'u-admin', 'org-1'),
    ).rejects.toThrow('outbox save err');
  });

  it('covers getOutboxMessages validation, DB record mapping, DB fallback, SMTP error, and missing template throw', async () => {
    const now = new Date('2026-12-01T00:00:00Z');
    const prisma = {
      userMembership: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValue({ userId: 'u-admin', role: 'ORG_ADMIN', status: 'ACTIVE' }),
      },
      notificationOutbox: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([
            {
              id: 'ob-1',
              recipientEmail: 'x@acme.com',
              eventType: 'PROGRAM_INVITATION',
              payloadJson: '{"ok":true}',
              status: 'SENT',
              sentAt: now,
              createdAt: now,
            },
            {
              id: 'ob-2',
              recipientEmail: 'y@acme.com',
              eventType: 'PROGRAM_INVITATION',
              payloadJson: '',
              status: 'PENDING',
              sentAt: null,
              createdAt: now,
            },
          ])
          .mockRejectedValueOnce(new Error('db read fail')),
      },
    } as any;
    prisma.withTenantContext = vi.fn(async (_orgId: string, fn: (tx: any) => Promise<any>) => fn(prisma));

    const service = new EmailService(prisma);

    await expect(service.getOutboxMessages(10, undefined, 'org-1')).rejects.toThrow(ForbiddenException);
    await expect(service.getOutboxMessages(10, 'u-1', undefined)).rejects.toThrow(ForbiddenException);
    await expect(service.getOutboxMessages(10, 'u-nonadmin', 'org-1')).rejects.toThrow(ForbiddenException);

    const dbMsgs = await service.getOutboxMessages(10, 'u-admin', 'org-1');
    expect(dbMsgs).toHaveLength(2);
    expect(dbMsgs[0].payload).toEqual({ ok: true });
    expect(dbMsgs[1].payload).toEqual({});

    await expect(service.getOutboxMessages(10, 'u-admin', 'org-1')).rejects.toThrow(InternalServerErrorException);

    // Missing template error
    expect(() => service.resolveTemplatePath('does-not-exist-template')).toThrow(
      'Email template "does-not-exist-template.ejs" not found.',
    );

    // sendTemplatedMail without fromName + failure catch (both Error and string)
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_PORT = 'bad-port';
    process.env.GMAIL_USER = 'sender@example.com';
    process.env.GMAIL_APP_PASSWORD = 'secret';

    const cfg = service.getSmtpConfig();
    expect(cfg?.port).toBe(587);

    const sendMail = vi
      .fn()
      .mockRejectedValueOnce(new Error('smtp boom'))
      .mockRejectedValueOnce('smtp string err')
      .mockResolvedValueOnce({ messageId: 'ok' });
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail } as any);

    expect(
      await service.sendTemplatedMail({
        to: 'a@b.com',
        subject: 'Hi',
        text: 'Body',
        templateName: 'program-invitation',
        templateData: {
          subject: 'Hi',
          directAccepted: false,
          programName: 'Core',
          role: 'TRIAGER',
          inviter: 'Admin',
          inviterEmail: 'admin@b.com',
          effectiveActionUrl: 'http://localhost:3000/onboarding',
          buttonLabel: 'Accept',
          outboxId: '1',
          sentAt: now.toISOString(),
        },
      }),
    ).toBe(false);

    expect(
      await service.sendTemplatedMail({
        to: 'a@b.com',
        subject: 'Hi',
        text: 'Body',
        templateName: 'program-invitation',
        templateData: {
          subject: 'Hi',
          directAccepted: true,
          programName: 'Core',
          role: 'TRIAGER',
          inviter: 'Admin',
          inviterEmail: 'admin@b.com',
          effectiveActionUrl: 'http://localhost:3000/workspace',
          buttonLabel: 'Open',
          outboxId: '2',
          sentAt: now.toISOString(),
        },
      }),
    ).toBe(false);

    expect(
      await service.sendTemplatedMail({
        to: 'a@b.com',
        subject: 'Hi',
        text: 'Body',
        templateName: 'program-invitation',
        templateData: {
          subject: 'Hi',
          directAccepted: false,
          programName: 'Core',
          role: 'TRIAGER',
          inviter: 'Admin',
          inviterEmail: 'admin@b.com',
          effectiveActionUrl: 'http://localhost:3000/onboarding',
          buttonLabel: 'Accept',
          outboxId: '3',
          sentAt: now.toISOString(),
        },
      }),
    ).toBe(true);
  });

  it('validates SendInvitationDto', async () => {
    const valid = plainToInstance(SendInvitationDto, {
      email: 'invitee@acme.com',
      role: 'TRIAGER',
      programName: 'Core',
    });
    expect(await validate(valid)).toHaveLength(0);

    const invalid = plainToInstance(SendInvitationDto, {
      email: 'bad-email',
      role: '',
      programName: '',
    });
    expect((await validate(invalid)).length).toBeGreaterThan(0);
  });
});
