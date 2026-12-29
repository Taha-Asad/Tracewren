import { ForbiddenException, Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { randomBytes, createHash, randomUUID } from 'crypto';
import { existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import ejs from 'ejs';
import nodemailer from 'nodemailer';
import { PrismaService } from '../database/prisma.service.js';
import { SendInvitationDto } from './dto/send-invitation.dto.js';

export interface EmailDispatchRecord {
  organizationId?: string;
  id: string;
  recipientEmail: string;
  eventType: string;
  subject: string;
  payload: Record<string, any>;
  status: 'PENDING' | 'SENT' | 'FAILED';
  sentAt: string;
}

const ROLE_NAMES: Record<string, string> = {
  LEAD_TRIAGER: 'lead triager',
  TRIAGER: 'triager',
  REVIEWER: 'reviewer',
  REMEDIATOR: 'fixer',
  RESEARCHER: 'researcher',
};
const defenderRoleOf = (role: string) =>
  role === 'LEAD_TRIAGER' || role === 'REVIEWER' || role === 'REMEDIATOR' ? role : ('TRIAGER' as const);

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(private readonly prisma: PrismaService) {}

  private async runWithTenant<T>(organizationId: string, fn: (tx: PrismaService) => Promise<T>): Promise<T> {
    return this.prisma.withTenantContext(organizationId, (tx) => fn(tx as unknown as PrismaService));
  }

  /**
   * Dispatches a program invitation email with a cryptographic onboarding token
   * and records it in the Notification Outbox (FR-1.5, Class A metadata).
   *
   * If the invitee is already an active user on the platform, automatically links
   * them to the target organization and program as an active Defender/Triager.
   *
   * If live SMTP relay credentials exist in the environment (SMTP_HOST or GMAIL_USER),
   * transmits the actual email via RFC 5322 transport.
   */
  async sendProgramInvitation(dto: SendInvitationDto, userId: string, authorizedOrgId: string): Promise<{
    success: boolean;
    outboxId: string;
    recipient: string;
    programName: string;
    role: string;
    inviteToken: string;
    sentAt: string;
    onboardingUrl: string;
    directAccepted: boolean;
    smtpSent: boolean;
    message: string;
  }> {
    const orgId = authorizedOrgId;
    if (!orgId || (dto.organizationId && dto.organizationId !== orgId)) throw new ForbiddenException('Active organization scope is required.');
    const membership = await this.runWithTenant(orgId, (tx) =>
      tx.userMembership.findFirst({
        where: { userId, organizationId: orgId, status: 'ACTIVE', role: { in: ['ORG_OWNER', 'ORG_ADMIN'] } },
        include: { user: { select: { email: true, fullName: true } } },
      }),
    );
    if (!membership) throw new ForbiddenException('Active organization administrator membership is required.');
    const rawToken = randomBytes(24).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const sentAt = new Date().toISOString();
    const outboxId = randomUUID();
    const normalizedEmail = dto.email.toLowerCase().trim();
    const isResearcher = dto.role === 'RESEARCHER';
    const roleName = ROLE_NAMES[dto.role] ?? dto.role;

    // Sender identity comes from the authenticated inviter, never from the request body
    // (a client-supplied reply-to would let any admin spoof the invitation sender).
    const inviterUser = (membership as { user?: { email?: string | null; fullName?: string | null } | null }).user;
    const inviter = inviterUser?.fullName?.trim() || 'Workspace Security Team';
    const inviterEmail = inviterUser?.email?.trim() || undefined;
    const appBaseUrl = process.env.APP_URL || 'http://localhost:3000';

    // 1. Resolve Organization & Program IDs (fail closed on cross-org mismatch)
    let programId: string | undefined;
    let programSlug = '';

    try {
      if (this.prisma.program) {
        const orClauses: Array<{ slug?: string; name?: string }> = [];
        if (dto.programSlug && dto.programSlug.trim()) {
          orClauses.push({ slug: dto.programSlug.trim() });
        }
        if (dto.programName && dto.programName.trim()) {
          orClauses.push({ name: dto.programName.trim() });
        }
        const foundProg =
          orClauses.length > 0
            ? await this.runWithTenant(orgId, (tx) =>
                tx.program.findFirst({
                  where: {
                    organizationId: orgId,
                    OR: orClauses,
                  },
                  select: { id: true, organizationId: true, name: true, slug: true },
                }),
              )
            : null;
        if (foundProg) {
          if (foundProg.organizationId !== orgId) {
            throw new ForbiddenException('Program is outside the active organization.');
          }
          programId = foundProg.id;
          programSlug = foundProg.slug;
        }
      }
    } catch (err: unknown) {
      if (err instanceof ForbiddenException) throw err;
      // Suppress transient DB lookup errors so fail-closed check below rejects
    }
    if (!programId) throw new ForbiddenException('Program is outside the active organization or does not exist.');


    // 2. Check if the recipient is an already-registered defender on this platform
    let directAccepted = false;
    try {
      if (this.prisma.user && orgId) {
        const existingUser = await this.prisma.user.findUnique({
          where: { email: normalizedEmail },
        });

        // A researcher joins by opening the link, never silently (FR-1.5b).
        if (existingUser && !isResearcher) {
          const defenderRole = defenderRoleOf(dto.role);

          // Ensure organization membership & program defender assignment inside tenant RLS context
          await this.runWithTenant(orgId, async (tx) => {
            if (tx.userMembership) {
              const existingMembership = tx.userMembership.findUnique
                ? await tx.userMembership.findUnique({
                    where: { organizationId_userId: { organizationId: orgId, userId: existingUser.id } },
                  })
                : null;
              const preservedRole =
                existingMembership?.role === 'ORG_OWNER' || existingMembership?.role === 'ORG_ADMIN'
                  ? existingMembership.role
                  : 'ORG_DEFENDER';
              await tx.userMembership.upsert({
                where: { organizationId_userId: { organizationId: orgId, userId: existingUser.id } },
                update: { role: preservedRole as any, status: 'ACTIVE' },
                create: { organizationId: orgId, userId: existingUser.id, role: 'ORG_DEFENDER', status: 'ACTIVE' },
              });
            }
            if (programId && tx.programDefender) {
              await tx.programDefender.upsert({
                where: { programId_userId: { programId, userId: existingUser.id } },
                update: { role: defenderRole as any, isActive: true },
                create: { organizationId: orgId, programId, userId: existingUser.id, role: defenderRole as any, isActive: true },
              });
              // FR-3.3a: an open report form lacks the new teammate's key and must reload the keyring.
              await tx.program?.update?.({ where: { id: programId }, data: { recipientSetVersion: { increment: 1 } } });
            }
          });

          directAccepted = true;
          this.logger.log(
            `[EMAIL SERVICE] User [${dto.email}] is already registered: auto-assigned as [${defenderRole}] to program [${dto.programName}].`,
          );
        }
      }
    } catch (err: unknown) {
      this.logger.warn(`Could not auto-link defender: ${err instanceof Error ? err.message : String(err)}`);
    }

    // The link carries the token only. What it grants is read from the invitation row when it is opened.
    const joinPath = isResearcher ? `/programs/${encodeURIComponent(programSlug)}/join` : '/invite';
    const onboardingUrl = `${appBaseUrl}${joinPath}?token=${rawToken}`;
    const workspaceDirectUrl = `${appBaseUrl}/workspace?orgId=${orgId}`;
    const effectiveActionUrl = directAccepted ? workspaceDirectUrl : onboardingUrl;

    const emailSubject = directAccepted
      ? `You were added to ${dto.programName} on BugBountyTracker`
      : isResearcher
        ? `You are invited to the ${dto.programName} program on BugBountyTracker`
        : `You are invited to join ${dto.programName} on BugBountyTracker`;

    // 3. Persist ProgramInvitation record inside tenant RLS context (fail closed on DB errors — BYP-018)
    if (orgId && programId && this.prisma.programInvitation) {
      await this.runWithTenant(orgId, (tx) =>
        tx.programInvitation.create({
          data: {
            organizationId: orgId,
            programId,
            tokenHash,
            inviteeEmail: normalizedEmail,
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
            acceptedAt: directAccepted ? new Date() : null,
            kind: isResearcher ? 'RESEARCHER' : 'DEFENDER',
            defenderRole: defenderRoleOf(dto.role),
          },
        }),
      );
    }

    // 4. Attempt real SMTP delivery via EJS template if credentials exist in environment
    const buttonLabel = directAccepted ? 'Open the workspace' : 'Accept the invitation';
    const textBody = directAccepted
      ? `${inviter} added you to ${dto.programName} as ${roleName}.\n\nOpen the workspace:\n${effectiveActionUrl}`
      : `${inviter} invited you to ${dto.programName} as ${roleName}.\n\nAccept the invitation within 7 days:\n${effectiveActionUrl}`;

    const smtpSent = await this.sendTemplatedMail({
      to: dto.email,
      fromName: inviter,
      replyTo: inviterEmail,
      subject: emailSubject,
      text: textBody,
      templateName: 'program-invitation',
      templateData: {
        subject: emailSubject,
        directAccepted,
        programName: dto.programName,
        role: roleName,
        inviter,
        inviterEmail,
        effectiveActionUrl,
        buttonLabel,
        outboxId,
        sentAt,
      },
    });

    // 5. Persist Class A metadata only to NotificationOutbox (never persist raw invite token)
    const redactedOnboardingUrl = `${appBaseUrl}${joinPath}?token=[REDACTED]`;
    const outboxStatus: 'SENT' | 'PENDING' = smtpSent ? 'SENT' : 'PENDING';
    const payload = {
      action: 'PROGRAM_INVITATION_DISPATCHED',
      recipientEmail: dto.email,
      programName: dto.programName,
      programSlug: dto.programSlug || 'primary-program',
      role: dto.role,
      inviterName: inviter,
      inviterEmail,
      tokenHash,
      onboardingUrl: directAccepted ? workspaceDirectUrl : redactedOnboardingUrl,
      directWorkspaceUrl: workspaceDirectUrl,
      directAccepted,
      smtpSent,
      timestamp: sentAt,
      transport: smtpSent ? 'RFC 5322 SMTP Live Delivery' : 'RFC 5322 SMTP / Outbox Dispatcher',
    };

    if (orgId && this.prisma.notificationOutbox) {
      await this.runWithTenant(orgId, (tx) =>
        tx.notificationOutbox.create({
          data: {
            id: outboxId,
            organizationId: orgId,
            eventType: 'PROGRAM_INVITATION',
            recipientEmail: dto.email,
            payloadJson: JSON.stringify(payload),
            status: outboxStatus,
            sentAt: smtpSent ? new Date() : null,
          },
        }),
      );
    }

    // Outbox is persisted strictly in PostgreSQL NotificationOutbox (no in-memory fallback)

    const message = directAccepted
      ? `User ${dto.email} is an existing defender on this site and was instantly assigned to "${dto.programName}" as ${dto.role}!`
      : smtpSent
      ? `Invitation email delivered directly to ${dto.email} via live SMTP relay.`
      : `Invitation dispatched and recorded for ${dto.email}.`;

    return {
      success: true,
      outboxId,
      recipient: dto.email,
      programName: dto.programName,
      role: dto.role,
      inviteToken: rawToken,
      sentAt,
      onboardingUrl: effectiveActionUrl,
      directAccepted,
      smtpSent,
      message,
    };
  }

  /**
   * Retrieves recent dispatched email notifications from the outbox.
   */
  async getOutboxMessages(limit = 20, userId?: string, organizationId?: string): Promise<EmailDispatchRecord[]> {
    if (!userId || !organizationId) throw new ForbiddenException('Active organization scope is required.');
    const membership = await this.runWithTenant(organizationId, (tx) =>
      tx.userMembership.findFirst({
        where: { userId, organizationId, status: 'ACTIVE', role: { in: ['ORG_OWNER', 'ORG_ADMIN'] } },
      }),
    );
    if (!membership) throw new ForbiddenException('Active organization administrator membership is required.');
    try {
      const dbRecords = await this.runWithTenant(organizationId, (tx) =>
        tx.notificationOutbox.findMany({
          where: { organizationId },
          take: limit,
          orderBy: { createdAt: 'desc' },
        }),
      );

      return (dbRecords ?? []).map((r) => ({
        id: r.id,
        recipientEmail: r.recipientEmail,
        eventType: r.eventType,
        subject: `[Notification] ${r.eventType}`,
        payload: JSON.parse(r.payloadJson || '{}'),
        status: r.status as any,
        sentAt: r.sentAt ? r.sentAt.toISOString() : r.createdAt.toISOString(),
      }));
    } catch (err: unknown) {
      if (err instanceof ForbiddenException) throw err;
      this.logger.warn(`Failed to load notification outbox: ${err instanceof Error ? err.message : String(err)}`);
      throw new InternalServerErrorException('Failed to load notification outbox.');
    }
  }

  /**
   * Resolves SMTP transport configuration from environment variables,
   * supporting EMAIL_* (primary) as well as legacy SMTP_* and GMAIL_* keys.
   */
  getSmtpConfig(): { host: string; port: number; user: string; pass: string; secure: boolean } | null {
    const host = process.env.EMAIL_HOST || process.env.SMTP_HOST;
    const rawPort = process.env.EMAIL_PORT || process.env.SMTP_PORT || '587';
    const port = parseInt(rawPort, 10) || 587;
    const user = process.env.EMAIL_USER || process.env.SMTP_USER || process.env.GMAIL_USER;
    const pass = process.env.EMAIL_PASS || process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;

    if (!host || !user || !pass) return null;
    return { host, port, user, pass, secure: port === 465 };
  }

  /**
   * Locates an EJS template across both compiled dist/ and source src/ directories.
   */
  resolveTemplatePath(templateName: string): string {
    const currentDir = dirname(fileURLToPath(import.meta.url));
    const candidates = [
      join(currentDir, 'templates', `${templateName}.ejs`),
      join(process.cwd(), 'src', 'email', 'templates', `${templateName}.ejs`),
      join(process.cwd(), 'dist', 'email', 'templates', `${templateName}.ejs`),
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }
    throw new Error(`Email template "${templateName}.ejs" not found.`);
  }

  /**
   * Renders an EJS email template with the provided context variables.
   */
  async renderTemplate(templateName: string, data: Record<string, unknown>): Promise<string> {
    const templatePath = this.resolveTemplatePath(templateName);
    return ejs.renderFile(templatePath, data);
  }

  /**
   * Renders an EJS template and dispatches it over Nodemailer SMTP when configured.
   */
  async sendTemplatedMail(options: {
    to: string;
    subject: string;
    text: string;
    templateName: string;
    templateData: Record<string, unknown>;
    fromName?: string;
    replyTo?: string;
  }): Promise<boolean> {
    const smtp = this.getSmtpConfig();
    if (!smtp) {
      this.logger.log(
        `[EMAIL SERVICE] No SMTP relay configured (set EMAIL_HOST, EMAIL_USER, EMAIL_PASS). Skipping live dispatch for [${options.to}].`,
      );
      return false;
    }

    try {
      const html = await this.renderTemplate(options.templateName, options.templateData);
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: { user: smtp.user, pass: smtp.pass },
      });

      const safeFromName = options.fromName ? options.fromName.replace(/[\r\n"<>]/g, '').trim() : '';
      const fromHeader = safeFromName ? `"${safeFromName}" <${smtp.user}>` : smtp.user;
      await transporter.sendMail({
        from: fromHeader,
        to: options.to,
        replyTo: options.replyTo,
        subject: options.subject,
        text: options.text,
        html,
      });

      this.logger.log(`[EMAIL SERVICE] Live SMTP email delivered to [${options.to}] via ${smtp.host}:${smtp.port}.`);
      return true;
    } catch (err: unknown) {
      this.logger.error(`Live SMTP dispatch failed: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }
}
