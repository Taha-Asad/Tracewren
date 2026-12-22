import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { ActorType, MembershipRole, ProgramDefenderRole, type Prisma } from '@prisma/client';
import { decryptStoredGithubPat } from '../app-github.helper.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { cleanScopeList } from '../program-scope.js';
import { listGithubCommits } from './github-commits.js';
import type { ChangeRoleDto, UpdateProgramDto } from './programs.dto.js';

interface Caller {
  userId: string;
  organizationId: string;
  organizationSlug: string;
  role?: string;
}

@Injectable()
export class ProgramsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private assertAdmin(caller: Caller): void {
    if (caller.role !== MembershipRole.ORG_OWNER && caller.role !== MembershipRole.ORG_ADMIN) {
      throw new ForbiddenException('Organization owner or administrator role is required.');
    }
  }

  /** Edits, pauses or resumes a program (G-11). The address (slug) never changes, because links point at it. */
  async update(caller: Caller, programId: string, dto: UpdateProgramDto) {
    this.assertAdmin(caller);
    return this.prisma.withTenantContext(caller.organizationId, async (tx) => {
      const before = await tx.program.findFirst({ where: { id: programId, organizationId: caller.organizationId } });
      if (!before) throw new NotFoundException('That program does not exist.');
      const data: Prisma.ProgramUpdateInput = {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
        ...(dto.policyMarkdown !== undefined ? { policyMarkdown: dto.policyMarkdown.trim() } : {}),
        ...(dto.inScope !== undefined ? { inScopeAssets: cleanScopeList(dto.inScope) } : {}),
        ...(dto.outOfScope !== undefined ? { outOfScopeAssets: cleanScopeList(dto.outOfScope) } : {}),
        ...(dto.contactEmail !== undefined ? { contactEmail: dto.contactEmail.toLowerCase().trim() || null } : {}),
      };
      const pausing = dto.paused === true && !before.submissionsPausedAt;
      const resuming = dto.paused === false && before.submissionsPausedAt !== null;
      if (pausing) data.submissionsPausedAt = new Date();
      if (resuming) data.submissionsPausedAt = null;
      const edited = Object.keys(data).some((k) => k !== 'submissionsPausedAt');
      if (!edited && !pausing && !resuming) throw new BadRequestException('There is nothing to change.');

      const after = await tx.program.update({ where: { id: programId }, data });
      const actions = [...(edited ? ['PROGRAM_UPDATED'] : []), ...(pausing ? ['PROGRAM_PAUSED'] : []), ...(resuming ? ['PROGRAM_RESUMED'] : [])];
      for (const action of actions) await this.record(tx, caller, action, 'PROGRAM', programId);
      return {
        success: true,
        program: {
          id: after.id,
          name: after.name,
          slug: after.slug,
          visibility: after.visibility,
          policyMarkdown: after.policyMarkdown,
          inScope: after.inScopeAssets,
          outOfScope: after.outOfScopeAssets,
          contactEmail: after.contactEmail,
          submissionsPausedAt: after.submissionsPausedAt?.toISOString() ?? null,
        },
      };
    });
  }

  /**
   * Changes what a member may do (G-12). Only the owner decides who is an administrator; ownership itself is
   * never given or taken here, and nobody changes their own organization role.
   */
  async changeRole(caller: Caller, defenderId: string, dto: ChangeRoleDto) {
    this.assertAdmin(caller);
    if (!dto.programRole && !dto.organizationRole) throw new BadRequestException('Choose a role.');
    return this.prisma.withTenantContext(caller.organizationId, async (tx) => {
      const defender = await tx.programDefender.findFirst({ where: { id: defenderId, organizationId: caller.organizationId, isActive: true } });
      if (!defender) throw new NotFoundException('That member is not on this program.');
      const key = { organizationId_userId: { organizationId: caller.organizationId, userId: defender.userId } };
      const membership = await tx.userMembership.findUnique({ where: key });
      if (!membership || membership.status !== 'ACTIVE') throw new NotFoundException('That member is not active.');

      if (dto.organizationRole && dto.organizationRole !== membership.role) {
        if (caller.role !== MembershipRole.ORG_OWNER) throw new ForbiddenException('Only the owner can change who is an administrator.');
        if (membership.role === MembershipRole.ORG_OWNER || defender.userId === caller.userId) {
          throw new ConflictException('The owner role cannot be changed here.');
        }
        await tx.userMembership.update({ where: key, data: { role: dto.organizationRole } });
        await this.record(tx, caller, 'MEMBER_ORG_ROLE_CHANGED', 'USER', defender.userId);
      }
      if (dto.programRole && dto.programRole !== defender.role) {
        await tx.programDefender.update({ where: { id: defender.id }, data: { role: dto.programRole as ProgramDefenderRole } });
        await this.record(tx, caller, 'MEMBER_PROGRAM_ROLE_CHANGED', 'PROGRAM_DEFENDER', defender.id);
      }
      return { success: true, programRole: dto.programRole ?? defender.role, organizationRole: dto.organizationRole ?? membership.role };
    });
  }

  /**
   * FR-6.2c: recent commits of the connected repository, for a recipient of the report being fixed. The token is
   * decrypted here and used outside any database transaction; it is never returned or logged.
   */
  async commits(caller: Caller, query: { reportId: string; branch?: string; page?: number }) {
    const context = await this.prisma.withTenantContext(caller.organizationId, async (tx) => {
      const report = await tx.report.findFirst({
        where: { id: query.reportId, organizationId: caller.organizationId },
        select: { recipients: { where: { userId: caller.userId }, select: { id: true }, take: 1 } },
      });
      if (!report || report.recipients.length === 0) throw new ForbiddenException('Only a recipient of this report can list commits for its fix.');
      const rows = await tx.$queryRaw<Array<{ selected_repo: string | null; selected_branch: string | null }>>`
        SELECT selected_repo, selected_branch FROM bbt_core.organization_github_configs WHERE organization_id = ${caller.organizationId}::uuid LIMIT 1`;
      return rows[0] ?? null;
    });
    if (!context?.selected_repo) throw new ConflictException('No GitHub repository is connected. An owner can connect one in Settings.');
    const token = await decryptStoredGithubPat(this.prisma, caller.organizationId);
    if (!token) throw new HttpException('The saved GitHub token is missing. An owner can add it again in Settings.', HttpStatus.CONFLICT);
    return listGithubCommits({ repo: context.selected_repo, branch: query.branch || context.selected_branch || 'main', page: query.page ?? 1, token });
  }

  private record(tx: Prisma.TransactionClient, caller: Caller, action: string, targetEntityType: string, targetEntityId: string) {
    return this.audit.appendEvent(
      {
        organizationId: caller.organizationId,
        organizationSlug: caller.organizationSlug,
        actorType: ActorType.DEFENDER,
        actorUserId: caller.userId,
        actorRoleCategory: caller.role,
        action,
        targetEntityType,
        targetEntityId,
      },
      tx,
    );
  }
}
