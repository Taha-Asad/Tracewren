import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ActorType, MembershipRole, ProgramDefenderRole, type Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { cleanScopeList } from '../program-scope.js';
import { askAboutCommit } from '../reports/commit-proof.js';
import { listGithubCommits } from './github-commits.js';
import { checkProgramRepo, listAccountRepos, loadGithubConnection, repoForFixes } from './program-repo.js';
import type { ChangeRoleDto, CheckCommitDto, UpdateProgramDto } from './programs.dto.js';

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
    const code = dto.repository === undefined ? null : await checkProgramRepo(dto.repository, await loadGithubConnection(this.prisma, caller.organizationId));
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
        ...(code ? { githubRepo: code.repo, githubBranch: code.branch } : {}),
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
          repository: after.githubRepo,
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

  /** Where the fix of a report is checked: its program's repository, for a recipient of that report only. */
  private async sourceFor(caller: Caller, reportId: string) {
    const program = await this.prisma.withTenantContext(caller.organizationId, async (tx) => {
      const report = await tx.report.findFirst({
        where: { id: reportId, organizationId: caller.organizationId },
        select: { program: { select: { githubRepo: true, githubBranch: true } }, recipients: { where: { userId: caller.userId }, select: { id: true }, take: 1 } },
      });
      if (!report || report.recipients.length === 0) throw new ForbiddenException('Only a recipient of this report can look up commits for its fix.');
      return report.program;
    });
    return repoForFixes(program, await loadGithubConnection(this.prisma, caller.organizationId));
  }

  /** FR-6.2c: recent commits to choose from. The token is used outside any transaction, and never returned or logged. */
  async commits(caller: Caller, query: { reportId: string; branch?: string; page?: number }) {
    const { repo, branch, token } = await this.sourceFor(caller, query.reportId);
    return listGithubCommits({ repo, branch: query.branch || branch, page: query.page ?? 1, token });
  }

  /** FR-6.2a and FR-6.2b: shows what GitHub knows about a commit before it is linked. Linking it asks again. */
  async checkCommit(caller: Caller, dto: CheckCommitDto) {
    const { repo, branch, token } = await this.sourceFor(caller, dto.reportId);
    return askAboutCommit({ repoName: repo, commitSha: dto.commitSha, targetBranch: dto.targetBranch?.trim() || branch, token });
  }

  /** DEC-047: the repositories a program can be tied to. Names only; the token stays here. */
  async repositories(caller: Caller) {
    this.assertAdmin(caller);
    const connection = await loadGithubConnection(this.prisma, caller.organizationId);
    if (!connection) return { connected: false, account: null, defaultRepository: null, repositories: [] };
    return { connected: true, account: connection.account, defaultRepository: connection.repo, repositories: await listAccountRepos(connection) };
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
