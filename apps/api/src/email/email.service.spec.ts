import { Test, TestingModule } from '@nestjs/testing';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import nodemailer from 'nodemailer';
import { EmailService } from './email.service.js';
import { EmailController } from './email.controller.js';
import { PrismaService } from '../database/prisma.service.js';

describe('EmailService & EmailController', () => {
  let service: EmailService;
  let controller: EmailController;
  const originalEnv = { ...process.env };

  const mockPrismaService: any = {
    userMembership: { findFirst: vi.fn().mockResolvedValue({ role: 'ORG_OWNER', status: 'ACTIVE' }) },
    program: { findFirst: vi.fn().mockResolvedValue({ id: 'program-id', organizationId: 'org-test-uuid', name: 'Acme Core Security', slug: 'acme-core' }) },
    organization: {
      findFirst: vi.fn().mockResolvedValue({ id: 'org-test-uuid' }),
    },
    programInvitation: {
      create: vi.fn().mockResolvedValue({ id: 'inv-1' }),
    },
    notificationOutbox: {
      create: vi.fn().mockImplementation((args) => Promise.resolve(args.data)),
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
  mockPrismaService.withTenantContext = vi.fn(async (_orgId: string, fn: (tx: any) => Promise<any>) =>
    fn(mockPrismaService),
  );

  beforeEach(async () => {
    delete process.env.EMAIL_HOST;
    delete process.env.EMAIL_USER;
    delete process.env.EMAIL_PASS;
    delete process.env.SMTP_HOST;

    const module: TestingModule = await Test.createTestingModule({
      controllers: [EmailController],
      providers: [
        EmailService,
        { provide: PrismaService, useValue: mockPrismaService },
      ],
    }).compile();

    service = module.get<EmailService>(EmailService);
    controller = module.get<EmailController>(EmailController);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
    expect(controller).toBeDefined();
  });

  it('should dispatch program invitation email and record in outbox', async () => {
    const result = await controller.sendInvitation('owner-id', 'org-test-uuid', {
      email: 'alex@northstar.example',
      role: 'TRIAGER',
      programName: 'Acme Core Security',
    });

    expect(result.success).toBe(true);
    expect(result.recipient).toBe('alex@northstar.example');
    expect(result.role).toBe('TRIAGER');
    expect(result.inviteToken).toBeDefined();
    expect(result.outboxId).toBeDefined();
    expect(result.message).toContain('alex@northstar.example');
  });

  it('should retrieve outbox messages', async () => {
    mockPrismaService.notificationOutbox.findMany.mockResolvedValueOnce([
      {
        id: 'ob-test-1',
        recipientEmail: 'elena@audit.example',
        eventType: 'PROGRAM_INVITATION',
        payloadJson: JSON.stringify({ programName: 'Acme Core Security' }),
        status: 'SENT',
        sentAt: new Date(),
        createdAt: new Date(),
      },
    ]);

    const outbox = await controller.getOutbox('owner-id', 'org-test-uuid', '10');
    expect(outbox.length).toBeGreaterThan(0);
    expect(outbox[0].recipientEmail).toBe('elena@audit.example');
  });

  it('rejects sending invitations when the caller lacks an active admin membership', async () => {
    mockPrismaService.userMembership.findFirst.mockResolvedValueOnce(null);
    await expect(service.sendProgramInvitation({
      email: 'person@example.test', role: 'TRIAGER', programName: 'Acme Core Security', programSlug: 'acme-core', organizationId: 'org-test-uuid',
    } as any, 'defender-id', 'org-test-uuid')).rejects.toMatchObject({ status: 403 });
  });

  it('scopes outbox reads to the active organization', async () => {
    await service.getOutboxMessages(5, 'owner-id', 'org-test-uuid');
    expect(mockPrismaService.notificationOutbox.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId: 'org-test-uuid' }, take: 5,
    }));
  });

  it('should render the EJS program-invitation template with escaped context', async () => {
    const html = await service.renderTemplate('program-invitation', {
      subject: 'Invite Test',
      directAccepted: false,
      programName: 'Taha Security <Scope>',
      role: 'LEAD_TRIAGER',
      inviter: 'Program Owner',
      inviterEmail: 'owner@example.com',
      effectiveActionUrl: 'http://localhost:3000/onboarding?token=abc',
      buttonLabel: 'Accept Invitation',
      outboxId: 'outbox-123',
      sentAt: '2026-11-19T00:00:00Z',
    });

    expect(html).toContain('Taha Security &lt;Scope&gt;');
    expect(html).toContain('LEAD_TRIAGER');
    expect(html).toContain('http://localhost:3000/onboarding?token=abc');
    expect(html).toContain('expires in 7 days');
    expect(html).not.toMatch(/BugBountyTrack[^e]/);
  });

  it('should read EMAIL_* env vars and dispatch rendered EJS via nodemailer', async () => {
    process.env.EMAIL_HOST = 'smtp.gmail.com';
    process.env.EMAIL_PORT = '465';
    process.env.EMAIL_USER = 'sender@example.com';
    process.env.EMAIL_PASS = 'app-secret';

    const sendMailMock = vi.fn().mockResolvedValue({ messageId: 'msg-1' });
    const createTransportSpy = vi
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue({ sendMail: sendMailMock } as any);

    const result = await controller.sendInvitation('owner-id', 'org-test-uuid', {
      email: 'triager@example.com',
      role: 'TRIAGER',
      programName: 'Taha Security Program',
    });

    expect(result.smtpSent).toBe(true);
    expect(createTransportSpy).toHaveBeenCalledWith({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: 'sender@example.com', pass: 'app-secret' },
    });
    expect(sendMailMock).toHaveBeenCalledOnce();
    const mailArgs = sendMailMock.mock.calls[0][0];
    expect(mailArgs.to).toBe('triager@example.com');
    expect(mailArgs.html).toContain('Taha Security Program');
    expect(mailArgs.html).toContain('Accept the invitation');
  });
  it('takes the invitation sender from the authenticated inviter and ignores a client-supplied reply-to', async () => {
    process.env.EMAIL_HOST = 'smtp.example.com';
    process.env.EMAIL_USER = 'sender@example.com';
    process.env.EMAIL_PASS = 'app-secret';
    mockPrismaService.userMembership.findFirst.mockResolvedValueOnce({
      role: 'ORG_OWNER',
      status: 'ACTIVE',
      user: { email: 'real-owner@example.com', fullName: 'Real Owner' },
    });
    const sendMailMock = vi.fn().mockResolvedValue({ messageId: 'msg-2' });
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: sendMailMock } as any);

    await controller.sendInvitation('owner-id', 'org-test-uuid', {
      email: 'triager@example.com',
      role: 'TRIAGER',
      programName: 'Taha Security Program',
      inviterName: 'Spoofed Sender',
      inviterEmail: 'attacker@evil.example',
    } as any);

    const mailArgs = sendMailMock.mock.calls[0][0];
    expect(mailArgs.replyTo).toBe('real-owner@example.com');
    expect(JSON.stringify(mailArgs)).not.toContain('attacker@evil.example');
    expect(JSON.stringify(mailArgs)).not.toContain('Spoofed Sender');
  });
  it('never persists the raw invitation token in the notification outbox (only its SHA-256)', async () => {
    const result: any = await controller.sendInvitation('owner-id', 'org-test-uuid', {
      email: 'triager@example.com',
      role: 'TRIAGER',
      programName: 'Taha Security Program',
    });
    const outboxCalls = mockPrismaService.notificationOutbox.create.mock.calls;
    expect(outboxCalls.length).toBeGreaterThan(0);
    const stored = String(outboxCalls[outboxCalls.length - 1][0].data.payloadJson);
    expect(result.inviteToken).toMatch(/^[0-9a-f]{48}$/);
    expect(stored).not.toContain(result.inviteToken);
    expect(stored).toContain('[REDACTED]');
  });

  it('propagates ProgramInvitation and NotificationOutbox persistence errors instead of returning success: true (BYP-018)', async () => {
    mockPrismaService.programInvitation.create.mockRejectedValueOnce(new Error('DB write failed: program_invitations'));
    await expect(
      controller.sendInvitation('owner-id', 'org-test-uuid', {
        email: 'triager@example.com',
        role: 'TRIAGER',
        programName: 'Taha Security Program',
      }),
    ).rejects.toThrow(/program_invitations/);

    mockPrismaService.notificationOutbox.create.mockRejectedValueOnce(new Error('DB write failed: notification_outbox'));
    await expect(
      controller.sendInvitation('owner-id', 'org-test-uuid', {
        email: 'triager@example.com',
        role: 'TRIAGER',
        programName: 'Taha Security Program',
      }),
    ).rejects.toThrow(/notification_outbox/);
  });
});
