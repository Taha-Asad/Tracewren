import { ConflictException, ForbiddenException, GoneException, Injectable, NotFoundException } from '@nestjs/common';
import { ActorType, MembershipRole } from '@prisma/client';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';

interface InvitationRow {
  invitation_id: string;
  organization_id: string;
  organization_name: string;
  organization_slug: string;
  program_id: string;
  program_name: string;
  program_slug: string;
  invitee_email: string;
  kind: 'DEFENDER' | 'RESEARCHER';
  defender_role: 'LEAD_TRIAGER' | 'TRIAGER' | 'REVIEWER' | 'REMEDIATOR';
  expires_at: Date;
  accepted_at: Date | null;
}

/**
 * Redeems invitation links (gaps G-02, G-27; FR-1.5b). What an invitation grants is read from its database row,
 * found by hashing the token inside PostgreSQL; nothing in the link's address is trusted.
 */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async find(token: string): Promise<InvitationRow> {
    const rows = await this.prisma.$transaction((tx) => tx.$queryRaw<InvitationRow[]>`SELECT * FROM bbt_core.fn_invitation_lookup(${token})`);
    if (!rows?.[0]) throw new NotFoundException('This invitation link is not valid. Ask for a new one.');
    return rows[0];
  }

  /** Shown before signing in, to the holder of the link only. */
  async lookup(token: string) {
    const inv = await this.find(token);
    return {
      kind: inv.kind,
      role: inv.kind === 'DEFENDER' ? inv.defender_role : null,
      organizationName: inv.organization_name,
      programName: inv.program_name,
      programSlug: inv.program_slug,
      email: inv.invitee_email,
      expiresAt: inv.expires_at.toISOString(),
      status: inv.accepted_at ? 'ACCEPTED' : inv.expires_at <= new Date() ? 'EXPIRED' : 'OPEN',
    };
  }

  /** Single use, and only for the account whose email was invited. */
  async accept(token: string, user: { id: string; email: string }) {
    const inv = await this.find(token);
    if (inv.invitee_email.toLowerCase() !== user.email.toLowerCase()) {
      throw new ForbiddenException(`This invitation was sent to ${inv.invitee_email}. Sign in with that address to accept it.`);
    }
    if (inv.accepted_at) throw new ConflictException('This invitation was already used.');
    if (inv.expires_at <= new Date()) throw new GoneException('This invitation has expired. Ask for a new one.');

    await this.prisma.withTenantContext(inv.organization_id, async (tx) => {
      const claimed = await tx.programInvitation.updateMany({
        where: { id: inv.invitation_id, acceptedAt: null, expiresAt: { gt: new Date() } },
        data: { acceptedAt: new Date(), acceptedByUserId: user.id },
      });
      if (claimed.count !== 1) throw new ConflictException('This invitation was already used.');

      const key = { organizationId_userId: { organizationId: inv.organization_id, userId: user.id } };
      const membership = await tx.userMembership.findUnique({ where: key, select: { role: true, status: true } });
      if (inv.kind === 'RESEARCHER') {
        // FR-1.2a: team members cannot report to their own organization.
        if (membership?.status === 'ACTIVE') {
          throw new ConflictException('You are a member of this organization, so you cannot join its program as a researcher.');
        }
        await tx.programResearcher.upsert({
          where: { programId_userId: { programId: inv.program_id, userId: user.id } },
          create: { programId: inv.program_id, userId: user.id, organizationId: inv.organization_id },
          update: {},
        });
      } else {
        // An owner or administrator keeps that role; anybody else becomes a defender.
        const keepsRole = membership?.role === MembershipRole.ORG_OWNER || membership?.role === MembershipRole.ORG_ADMIN;
        await tx.userMembership.upsert({
          where: key,
          create: { organizationId: inv.organization_id, userId: user.id, role: MembershipRole.ORG_DEFENDER, status: 'ACTIVE' },
          update: { status: 'ACTIVE', ...(keepsRole ? {} : { role: MembershipRole.ORG_DEFENDER }) },
        });
        await tx.programDefender.upsert({
          where: { programId_userId: { programId: inv.program_id, userId: user.id } },
          create: { organizationId: inv.organization_id, programId: inv.program_id, userId: user.id, role: inv.defender_role },
          update: { role: inv.defender_role, isActive: true },
        });
        // FR-3.3a: a form opened before this moment lacks the new teammate's key and must reload the keyring.
        await tx.program.update({ where: { id: inv.program_id }, data: { recipientSetVersion: { increment: 1 } } });
      }
      await this.audit.appendEvent(
        {
          organizationId: inv.organization_id,
          organizationSlug: inv.organization_slug,
          actorType: inv.kind === 'RESEARCHER' ? ActorType.HUNTER : ActorType.DEFENDER,
          actorUserId: user.id,
          action: inv.kind === 'RESEARCHER' ? 'RESEARCHER_JOINED_PROGRAM' : 'INVITATION_ACCEPTED',
          targetEntityType: 'PROGRAM_INVITATION',
          targetEntityId: inv.invitation_id,
        },
        tx,
      );
    });
    return { success: true, kind: inv.kind, organizationId: inv.organization_id, programSlug: inv.program_slug };
  }
}
