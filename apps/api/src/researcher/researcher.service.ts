import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ActorType } from '@prisma/client';
import { AuditService } from '../audit/audit.service.js';
import { CapacityDeadlinePausedException } from '../database/capacity-pause.js';
import { PrismaService } from '../database/prisma.service.js';
import { notifyUsers } from '../notifications/inbox.js';
import { publicTargets } from '../public-programs.helper.js';
import { KeysService } from '../keys/keys.service.js';
import type { HunterReportActionDto } from '../reports/dto/guest-mutation.dto.js';
import { RESEARCHER_REPORT_SELECT, assertResearcherPayload, runResearcherAction } from '../reports/researcher-actions.js';

export interface ResearcherReportContext {
  organizationId: string;
  organizationSlug: string;
}

/**
 * Everything a signed-in researcher does with their own reports and invited programs (gaps G-01, G-27).
 * The organization is never taken from the request: PostgreSQL finds it from the report and the caller's session.
 */
@Injectable()
export class ResearcherService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly keys: KeysService,
  ) {}

  /** Another researcher's report, a guest report and an unknown id all answer the same 404. */
  async context(userId: string, rawSessionToken: string, reportId: string): Promise<ResearcherReportContext> {
    const rows = await this.prisma.withUserContext(userId, (tx) =>
      tx.$queryRaw<Array<{ organization_id: string; organization_slug: string }>>`
        SELECT organization_id, organization_slug FROM bbt_core.fn_hunter_report_context(${rawSessionToken}, ${reportId}::uuid)`,
    );
    if (!rows?.[0]) throw new NotFoundException('That report does not exist in your account.');
    return { organizationId: rows[0].organization_id, organizationSlug: rows[0].organization_slug };
  }

  async getReport(userId: string, rawSessionToken: string, reportId: string) {
    const ctx = await this.context(userId, rawSessionToken, reportId);
    return this.prisma.withTenantContext(ctx.organizationId, async (tx) => {
      const report = await tx.report.findFirst({
        where: { id: reportId, organizationId: ctx.organizationId, hunterId: userId },
        select: RESEARCHER_REPORT_SELECT,
      });
      if (!report) throw new NotFoundException('That report does not exist in your account.');
      return report;
    });
  }

  async act(userId: string, rawSessionToken: string, reportId: string, dto: HunterReportActionDto) {
    assertResearcherPayload(dto);
    const ctx = await this.context(userId, rawSessionToken, reportId);
    const outcome = await this.prisma.withTenantContext(ctx.organizationId, async (tx) => {
      // Canonical lock order: organizations -> reports.
      await tx.$queryRaw`SELECT id FROM bbt_core.organizations WHERE id = ${ctx.organizationId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM bbt_core.reports WHERE id = ${reportId}::uuid AND organization_id = ${ctx.organizationId}::uuid FOR UPDATE`;
      const report = await tx.report.findFirst({ where: { id: reportId, organizationId: ctx.organizationId, hunterId: userId } });
      if (!report) throw new NotFoundException('That report does not exist in your account.');
      return runResearcherAction(tx, this.audit, {
        organizationId: ctx.organizationId,
        organizationSlug: ctx.organizationSlug,
        report,
        actor: { type: ActorType.HUNTER, userId },
        input: dto,
      });
    });
    if (outcome.paused) throw new CapacityDeadlinePausedException(outcome.code);
    return outcome.value;
  }

  /** Invitation-only programs that admitted this researcher. */
  async listPrograms(userId: string) {
    const joined = await this.prisma.withUserContext(userId, (tx) =>
      tx.programResearcher.findMany({ where: { userId }, orderBy: { joinedAt: 'desc' }, select: { programId: true, organizationId: true, joinedAt: true } }),
    );
    const programs = await Promise.all(joined.map((j) => this.readProgram(j.organizationId, j.programId).then((p) => p && { ...p, joinedAt: j.joinedAt.toISOString() })));
    return programs.filter((p) => p !== null);
  }

  /** The page of an invitation-only program: for the researchers it invited, and for its own team to look at. Everyone else gets 403. */
  async getPage(userId: string, slug: string) {
    return (await this.teamProgram(userId, slug)) ?? this.getProgram(userId, slug);
  }

  /**
   * A program of an organization this person works in. Memberships are read first, then each organization in its own context.
   * Removing a teammate ends their program access but leaves the membership row, so a defender also needs a program they still work on.
   */
  private async teamProgram(userId: string, slug: string) {
    const teams = await this.prisma.withUserContext(userId, (tx) =>
      tx.userMembership.findMany({ where: { userId, status: 'ACTIVE' }, select: { organizationId: true, role: true } }),
    );
    for (const { organizationId, role } of teams) {
      const own = await this.prisma.withTenantContext(organizationId, async (tx) => {
        if (role === 'ORG_DEFENDER' && (await tx.programDefender.count({ where: { organizationId, userId, isActive: true } })) === 0) return null;
        return tx.program.findFirst({ where: { slug: slug.toLowerCase().trim(), organizationId }, select: { id: true } });
      });
      if (own) return this.readProgram(organizationId, own.id);
    }
    return null;
  }

  /** FR-1.5b: an invitation-only program someone may report to. Signed-in people who were not invited get 403, its own team included. */
  async getProgram(userId: string, slug: string) {
    const program = (await this.listPrograms(userId)).find((p) => p.slug === slug.toLowerCase().trim());
    if (!program) throw new ForbiddenException('This program is invitation-only. Open the invitation link from your email to join it.');
    return program;
  }

  async getReportKeyring(userId: string, rawSessionToken: string, reportId: string): Promise<string> {
    const ctx = await this.context(userId, rawSessionToken, reportId);
    return this.keys.getReportKeyringArmor(ctx.organizationId, reportId);
  }

  async getKeyring(userId: string, slug: string): Promise<string> {
    const program = await this.getProgram(userId, slug);
    return this.keys.getInvitedProgramKeyringArmor(program.organizationId, program.id);
  }

  private readProgram(organizationId: string, programId: string) {
    return this.prisma.withTenantContext(organizationId, async (tx) => {
      const p = await tx.program.findFirst({
        where: { id: programId, organizationId },
        select: {
          id: true,
          name: true,
          slug: true,
          visibility: true,
          policyMarkdown: true,
          inScopeAssets: true,
          outOfScopeAssets: true,
          contactEmail: true,
          submissionsPausedAt: true,
          banner: { select: { sha256: true } },
          recipientSetVersion: true,
          createdAt: true,
          organization: { select: { id: true, name: true, slug: true, domain: true, domainVerified: true } },
        },
      });
      if (!p) return null;
      return {
        id: p.id,
        organizationId,
        name: p.name,
        slug: p.slug,
        visibility: p.visibility,
        policyMarkdown: p.policyMarkdown,
        inScope: p.inScopeAssets,
        outOfScope: p.outOfScopeAssets,
        contactEmail: p.contactEmail,
        submissionsPaused: p.submissionsPausedAt !== null,
        banner: p.banner ? `/api/v1/hunter/programs/${encodeURIComponent(p.slug)}/banner?v=${p.banner.sha256.slice(0, 16)}` : null,
        recipientSetVersion: p.recipientSetVersion,
        targets: publicTargets(),
        createdAt: p.createdAt.toISOString(),
        organization: p.organization,
      };
    });
  }

  /** Public credit asked for by the researcher, decided by the team (G-25). */
  async decideCredit(organizationId: string, organizationSlug: string, userId: string, reportId: string, publish: boolean) {
    return this.prisma.withTenantContext(organizationId, async (tx) => {
      const row = await tx.programAcknowledgment.findFirst({ where: { reportId, organizationId }, select: { id: true, status: true, displayName: true, report: { select: { hunterId: true, displayId: true, operationalLabel: true } } } });
      if (!row) throw new NotFoundException('The researcher has not asked for a public thank you.');
      const status = publish ? 'PUBLISHED' : 'DECLINED';
      if (row.status === status) throw new ConflictException(`This request is already ${status.toLowerCase()}.`);
      await tx.programAcknowledgment.update({ where: { id: row.id }, data: { status, decidedAt: new Date(), decidedByUserId: userId } });
      await this.audit.appendEvent(
        {
          organizationId,
          organizationSlug,
          reportId,
          actorType: ActorType.DEFENDER,
          actorUserId: userId,
          action: publish ? 'ACKNOWLEDGMENT_PUBLISHED' : 'ACKNOWLEDGMENT_DECLINED',
          targetEntityType: 'PROGRAM_ACKNOWLEDGMENT',
          targetEntityId: row.id,
        },
        tx,
      );
      // The researcher with an account hears the answer; a guest sees it on their report page.
      await notifyUsers(
        tx,
        { organizationId, reportId, eventType: publish ? 'CREDIT_PUBLISHED' : 'CREDIT_DECLINED', displayId: row.report.displayId, operationalLabel: row.report.operationalLabel },
        [row.report.hunterId],
      );
      return { success: true, displayName: row.displayName, status };
    });
  }
}
