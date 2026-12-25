import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from './database/prisma.service.js';
import { quotaCodeFromError } from './database/quota-errors.js';
import { OperationalLabel, Prisma, ReportState } from '@prisma/client';
import * as crypto from 'crypto';
import { fetchPublicPrograms, fetchPublicProgramBySlug } from './public-programs.helper.js';
import { proveCommit } from './reports/commit-proof.js';
import { needsCommitProof, saveRemediationRecord } from './reports/remediation-record.helper.js';
import { extractOpenPgpV6KeyFingerprintsFromArmor, parseOpenPgpV6EncryptedMessage } from './crypto/openpgp-envelope.helper.js';
import { AuditService } from './audit/audit.service.js';
import { VerifyGithubCommitInput } from './crypto/github-verify.helper.js';
import { decryptStoredGithubPat, loadOrgGithubConfig, persistOrgGithubConfig, verifyGithubCommitWithStoredPat } from './app-github.helper.js';
import { slaTriageDueFor } from './reports/sla-policy.js';
import { cleanScopeList } from './program-scope.js';
import { CLOSED_REPORT_STATES } from './reports/report-fsm.js';
import { listReports, type ReportListPage, type ReportListQuery } from './reports/report-list.js';
import { computeReportDisplayId } from './reports/display-id.js';
import { senderNameAndRole } from './reports/message-sender.js';
import { notifyUsers } from './notifications/inbox.js';
export { computeReportDisplayId };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class AppService {
  private readonly logger = new Logger(AppService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  getHello(): string {
    return 'Hello World!';
  }

  private async runWithTenant<T>(
    organizationId: string,
    fn: (tx: PrismaService) => Promise<T>,
  ): Promise<T> {
    if (!organizationId || !UUID_RE.test(organizationId)) {
      throw new BadRequestException('A valid organizationId UUID is required.');
    }
    return this.prisma.withTenantContext(organizationId, (tx) => fn(tx as unknown as PrismaService));
  }

  private async findReportInTx(
    tx: PrismaService,
    reportId: string,
    organizationId: string,
  ): Promise<any> {
    if (!reportId) return null;
    const clean = reportId.trim();

    if (UUID_RE.test(clean)) {
      try {
        const found = await tx.report.findUnique({
          where: { id: clean, organizationId },
          include: { organization: true, program: true, assignedDefender: true },
        });
        if (found) return found;
      } catch {
        // Fallback to displayId/prefix
      }
    }

    try {
      const byDisplayId = await tx.report.findFirst({
        where: {
          organizationId,
          displayId: { equals: clean, mode: 'insensitive' },
        },
        include: { organization: true, program: true, assignedDefender: true },
      });
      if (byDisplayId) return byDisplayId;
    } catch {
      // Fallback to prefix/title
    }

    const prefix = clean.toUpperCase().startsWith('REP-')
      ? clean.substring(4).toLowerCase()
      : clean.toLowerCase();

    if (/^[0-9a-f]{6,32}$/i.test(prefix)) {
      try {
        const matchingReports = await tx.$queryRawUnsafe<any[]>(
          `SELECT id FROM bbt_core.reports WHERE id::text LIKE $1 AND organization_id = $2::uuid LIMIT 1`,
          `${prefix}%`,
          organizationId,
        );
        if (matchingReports.length > 0) {
          return tx.report.findUnique({
            where: { id: matchingReports[0].id, organizationId },
            include: { organization: true, program: true, assignedDefender: true },
          });
        }
      } catch {
        // Fallback
      }
    }

    try {
      return await tx.report.findFirst({
        where: {
          organizationId,
          titleCiphertext: { contains: clean, mode: 'insensitive' },
        },
        include: { organization: true, program: true, assignedDefender: true },
      });
    } catch {
      return null;
    }
  }

  async findReport(reportId: string, organizationId: string): Promise<any> {
    if (!reportId || !organizationId) return null;
    return this.runWithTenant(organizationId, (tx) =>
      this.findReportInTx(tx, reportId, organizationId),
    );
  }

  async getPublicPrograms(): Promise<any[]> {
    return fetchPublicPrograms(this.prisma);
  }

  async getPublicProgramBySlug(slug: string): Promise<any | null> {
    return fetchPublicProgramBySlug(this.prisma, slug);
  }

  async getPrograms(orgId: string): Promise<any[]> {
    if (!orgId) return [];
    try {
      return await this.runWithTenant(orgId, async (tx) => {
        const dbProgs = await tx.program.findMany({
          where: { organizationId: orgId },
          include: {
            organization: { select: { id: true, name: true, slug: true } },
            _count: {
              select: {
                reports: { where: { state: { notIn: [...CLOSED_REPORT_STATES] } } },
                defenders: { where: { isActive: true } },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        });
        return dbProgs.map((p) => ({
          id: p.id,
          organizationId: p.organizationId,
          name: p.name,
          slug: p.slug,
          visibility: p.visibility,
          recipientSetVersion: p.recipientSetVersion,
          recoveryPublicKey: p.recoveryPublicKey,
          policyMarkdown: p.policyMarkdown,
          inScope: p.inScopeAssets ?? [],
          outOfScope: p.outOfScopeAssets ?? [],
          contactEmail: p.contactEmail ?? null,
          submissionsPausedAt: p.submissionsPausedAt?.toISOString() ?? null,
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
          organization: p.organization,
          activeReportsCount: p._count?.reports ?? 0,
          defendersCount: p._count?.defenders ?? 0,
        }));
      });
    } catch (err: unknown) {
      if (err instanceof HttpException || quotaCodeFromError(err)) throw err;
      this.logger.warn(`Failed to load programs from DB: ${err instanceof Error ? err.message : String(err)}`);
      throw new InternalServerErrorException('Failed to load organization programs.');
    }
  }

  async createProgram(body: any, userId: string): Promise<{ success: boolean; program: any }> {
    const slug = (body.slug || '').toLowerCase().trim();
    const name = body.name || slug;
    const visibility = body.visibility === 'INVITE_ONLY' ? 'INVITE_ONLY' : 'PUBLIC';
    const policyMarkdown = body.safeHarborPolicy || 'Standard safe harbor terms applied.';
    const targetOrgId = body.organizationId;

    if (!targetOrgId || !UUID_RE.test(targetOrgId)) {
      throw new BadRequestException('A valid organizationId UUID is required.');
    }
    if (!slug) {
      throw new BadRequestException('Program slug is required.');
    }

    await this.assertOrganizationRole(userId, targetOrgId, ['ORG_OWNER', 'ORG_ADMIN']);

    try {
      const prog = await this.runWithTenant(targetOrgId, async (tx) => {
        // FR-3.6: every program encrypts to the organization's Master Recovery Key set up during
        // onboarding. The key is never taken from the request (rotation is its own MFA-gated flow).
        const source = await tx.program.findFirst({
          where: { organizationId: targetOrgId, recoveryPublicKey: { contains: '-----BEGIN PGP PUBLIC KEY BLOCK-----' } },
          orderBy: { createdAt: 'asc' },
          select: { recoveryPublicKey: true },
        });
        if (!source?.recoveryPublicKey) {
          throw new ConflictException('Finish onboarding and set up the organization recovery key before creating a program.');
        }
        const created = await tx.program.create({
          data: {
            organizationId: targetOrgId,
            name,
            slug,
            visibility,
            recoveryPublicKey: source.recoveryPublicKey,
            policyMarkdown,
            inScopeAssets: cleanScopeList(body.inScope),
            outOfScopeAssets: cleanScopeList(body.outOfScope),
            contactEmail: body.contactEmail?.toLowerCase().trim() || null,
          },
        });
        // As in onboarding, whoever opens a program is its first defender (UC-05). Without one, reports would be
        // sealed to the offline recovery key alone and nobody in the workspace could read them.
        await tx.programDefender.create({
          data: { organizationId: targetOrgId, programId: created.id, userId, role: 'LEAD_TRIAGER' },
        });
        const organization = await tx.organization?.findUnique({ where: { id: targetOrgId }, select: { slug: true } });
        await this.auditService.appendEvent({
          organizationId: targetOrgId,
          organizationSlug: organization?.slug ?? targetOrgId,
          actorType: 'DEFENDER',
          actorUserId: userId,
          action: 'PROGRAM_CREATED',
          targetEntityType: 'PROGRAM',
          targetEntityId: created.id,
        }, tx as unknown as Prisma.TransactionClient);
        return created;
      });
      this.logger.log(`Created program [${prog.slug}] in database for tenant [${targetOrgId}]`);
      return { success: true, program: prog };
    } catch (err: unknown) {
      if (err instanceof HttpException || quotaCodeFromError(err)) throw err;
      this.logger.warn(`Failed to create program in DB: ${err instanceof Error ? err.message : String(err)}`);
      throw new InternalServerErrorException('Failed to persist program.');
    }
  }

  async getDefenders(orgId: string): Promise<any[]> {
    if (!orgId || !UUID_RE.test(orgId)) return [];
    try {
      return await this.runWithTenant(orgId, async (tx) => {
        const [defenders, reportCounts] = await Promise.all([
          tx.programDefender.findMany({
            where: { organizationId: orgId, isActive: true },
            include: {
              user: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                  memberships: {
                    where: { organizationId: orgId },
                    select: { role: true },
                  },
                  keys: {
                    where: { isActive: true },
                    select: { fingerprint: true },
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                  },
                },
              },
              program: {
                select: { id: true, name: true, slug: true },
              },
            },
            orderBy: { assignedAt: 'asc' },
          }),
          tx.report.groupBy({
            by: ['assignedDefenderId'],
            where: { organizationId: orgId },
            _count: { _all: true },
          }),
        ]);

        const assignedMap = new Map<string, number>();
        for (const item of reportCounts) {
          if (item.assignedDefenderId) {
            assignedMap.set(item.assignedDefenderId, item._count._all);
          }
        }

        return defenders.map((d) => {
          const orgRole = d.user?.memberships?.[0]?.role;
          let role = 'TRIAGER';
          if (orgRole === 'ORG_OWNER') role = 'ORG_OWNER';
          else if (orgRole === 'ORG_ADMIN') role = 'ORG_ADMIN';
          else if (d.role === 'LEAD_TRIAGER') role = 'LEAD_TRIAGER';
          else if (d.role === 'REVIEWER') role = 'REVIEWER';
          else if (d.role === 'REMEDIATOR') role = 'REMEDIATOR';

          return {
            id: d.id,
            userId: d.userId,
            name: d.user?.fullName || d.user?.email.split('@')[0] || 'Defender',
            email: d.user?.email || '',
            role,
            programRole: d.role,
            programId: d.programId,
            programName: d.program?.name || 'Security Program',
            programSlug: d.program?.slug || '',
            // Real key state: the member's newest active OpenPGP key, or none registered yet.
            keyStatus: d.user?.keys?.[0] ? 'Active key' : 'No key registered',
            keyFingerprint: d.user?.keys?.[0]?.fingerprint ?? '',
            activeReportsAssigned: d.userId ? assignedMap.get(d.userId) || 0 : 0,
            avatarColor: orgRole === 'ORG_OWNER' ? 'teal' : 'blue',
          };
        });
      });
    } catch (err: unknown) {
      if (err instanceof HttpException || quotaCodeFromError(err)) throw err;
      this.logger.warn(`Failed to load defenders from DB: ${err instanceof Error ? err.message : String(err)}`);
      throw new InternalServerErrorException('Failed to load organization defenders.');
    }
  }

  /** One page of the organization's reports, newest first (G-21). */
  async getReports(orgId: string, query: ReportListQuery = {}): Promise<ReportListPage> {
    if (!orgId || !UUID_RE.test(orgId)) return { items: [], nextCursor: null, total: 0 };
    try {
      return await this.runWithTenant(orgId, (tx) => listReports(tx, orgId, query));
    } catch (err: unknown) {
      if (err instanceof HttpException || quotaCodeFromError(err)) throw err;
      this.logger.warn(`Failed to load reports from DB: ${err instanceof Error ? err.message : String(err)}`);
      throw new InternalServerErrorException('Failed to load organization reports.');
    }
  }

  async createReport(body: any): Promise<{ success: boolean; report: any }> {
    const targetOrgId = body.organizationId;
    if (!targetOrgId || !UUID_RE.test(targetOrgId)) {
      throw new BadRequestException('A valid organizationId UUID is required.');
    }

    try {
      return await this.runWithTenant(targetOrgId, async (tx) => {
        let program = null;
        if (body.programSlug) {
          program = await tx.program.findFirst({
            where: { organizationId: targetOrgId, slug: body.programSlug },
          });
        }
        if (!program) {
          program = await tx.program.findFirst({
            where: { organizationId: targetOrgId },
          });
        }
        if (!program) {
          throw new NotFoundException('No active program found for this organization.');
        }

        const cvssVal = body.cvss !== undefined ? Number(body.cvss) : 6.5;
        let label: OperationalLabel = OperationalLabel.UNSPECIFIED_SECURITY_DEFECT;
        if (body.severity === 'Critical') label = OperationalLabel.AUTHENTICATION_BYPASS;
        else if (body.severity === 'High') label = OperationalLabel.REMOTE_CODE_EXECUTION;
        else if (body.severity === 'Medium') label = OperationalLabel.INJECTION_VULNERABILITY;

        const title = (body.title || 'Untitled Security Report').trim();
        const summary = (body.summary || '').trim();
        const digest = crypto.createHash('sha256').update(summary).digest('hex');

        let assignedUserId: string | null = null;
        if (body.assignedDefenderEmail) {
          const defUser = await tx.user.findUnique({
            where: { email: body.assignedDefenderEmail.toLowerCase().trim() },
          });
          if (defUser) {
            const memberCheck = await tx.userMembership.findFirst({
              where: { userId: defUser.id, organizationId: targetOrgId, status: 'ACTIVE' },
              select: { userId: true } satisfies Prisma.UserMembershipSelect,
            });
            if (memberCheck) assignedUserId = defUser.id;
          }
        }
        if (!assignedUserId) {
          const leadProgDef = await tx.programDefender.findFirst({
            where: { programId: program.id, isActive: true },
            orderBy: { assignedAt: 'asc' },
          });
          if (leadProgDef) assignedUserId = leadProgDef.userId;
        }

        const existingCount = await tx.report.count({ where: { programId: program.id } });
        let seq = existingCount + 1;
        let displayId = computeReportDisplayId(program.name || program.slug, body.orgSlug || program.slug, seq);
        while (await tx.report.findFirst({ where: { displayId } }).catch(() => null)) {
          seq++;
          displayId = computeReportDisplayId(program.name || program.slug, body.orgSlug || program.slug, seq);
        }

        let created: any = null;
        for (let attempt = 0; attempt < 5; attempt += 1) {
          try {
            created = await tx.report.create({
              data: {
                organizationId: targetOrgId,
                programId: program.id,
                displayId,
                reporterLabel: body.reporter
                  ? String(body.reporter).trim()
                  : body.hunterId
                  ? undefined
                  : 'Anonymous Researcher',
                hunterId: body.hunterId || undefined,
                operationalLabel: label,
                assetScope: (body.targetAsset || `https://${program.slug}.bugbountytracker.local/api`).trim(),
                cvssScore: cvssVal,
                cvssSuggested: cvssVal,
                slaTriageDue: slaTriageDueFor(cvssVal, new Date()),
                cvssVector: body.cvssVector || 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
                titleCiphertext: title,
                encryptedPayload: summary,
                payloadBodySha256: digest,
                state: ReportState.NEW,
                assignedDefenderId: assignedUserId,
              },
              include: { program: true, assignedDefender: true },
            });
            break;
          } catch (createErr: any) {
            if (createErr?.code === 'P2002' && attempt < 4) {
              seq += 1;
              displayId = computeReportDisplayId(program.name || program.slug, body.orgSlug || program.slug, seq);
              continue;
            }
            throw createErr;
          }
        }

        this.logger.log(`Created report [${created.id}] (displayId: ${displayId}) for program [${program.slug}] in DB`);
        const assignedName = created.assignedDefender
          ? created.assignedDefender.fullName || created.assignedDefender.email
          : 'Unassigned';

        return {
          success: true,
          report: {
            id: displayId,
            reportId: displayId,
            uuid: created.id,
            title: created.titleCiphertext,
            summary: created.encryptedPayload,
            severity: body.severity || 'Medium',
            cvss: cvssVal,
            status: 'Under review',
            state: created.state,
            stateVersion: created.stateVersion,
            remediationAttemptNo: 0,
            retestTimeoutDue: null,
            latestRemediation: null,
            environment: null,
            version: null,
            assignedDefender: assignedName,
            assignedDefenderId: created.assignedDefenderId,
            assignedDefenderEmail: created.assignedDefender?.email,
            targetAsset: created.assetScope,
            programSlug: program.slug,
            reporter: created.reporterLabel || 'Anonymous Researcher',
            createdAt: created.createdAt.toISOString(),
            updatedAt: (created.updatedAt ?? created.createdAt).toISOString(),
          },
        };
      });
    } catch (err: unknown) {
      if (err instanceof HttpException || quotaCodeFromError(err)) throw err;
      this.logger.warn(`Failed to create report in DB: ${err instanceof Error ? err.message : String(err)}`);
      throw new InternalServerErrorException('Failed to persist report.');
    }
  }

  async getDiscussions(reportId: string, organizationId: string): Promise<any[]> {
    try {
      return await this.runWithTenant(organizationId, async (tx) => {
        const report = await this.findReportInTx(tx, reportId, organizationId);
        if (!report) return [];
        const msgs = await tx.discussionMessage.findMany({
          where: { reportId: report.id },
          include: {
            senderUser: {
              include: {
                memberships: { where: { organizationId: report.organizationId } },
                assignedPrograms: { where: { programId: report.programId } },
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        });

        return msgs.map((m) => {
          const sender = senderNameAndRole(m.senderActorType, m.senderUser);
          const displayId = report.displayId || reportId;
          return {
            id: m.id,
            reportId: displayId,
            reportDisplayId: displayId,
            reportUuid: report.id,
            reportTitle: report.titleCiphertext,
            senderName: sender.name,
            senderRole: sender.role,
            senderActorType: m.senderActorType,
            lane: m.lane,
            content: m.encryptedBody,
            createdAt: m.createdAt.toISOString(),
            isEncrypted: true,
          };
        });
      });
    } catch (err: unknown) {
      if (err instanceof HttpException || quotaCodeFromError(err)) throw err;
      this.logger.warn(`Failed to load discussions: ${err instanceof Error ? err.message : String(err)}`);
      throw new InternalServerErrorException('Failed to load discussions.');
    }
  }

  async postDiscussion(
    reportId: string,
    body: any,
    organizationId: string,
  ): Promise<{ success: boolean; message: any }> {
    try {
      return await this.runWithTenant(organizationId, async (tx) => {
        const report = await this.findReportInTx(tx, reportId, organizationId);
        if (!report) {
          throw new NotFoundException(`Report ${reportId} not found.`);
        }
        if (body.recipientSetVersion !== report.program.recipientSetVersion) {
          throw new ConflictException('STALE_RECIPIENT_SET_VERSION');
        }

        const content = typeof body.content === 'string' ? body.content.trim() : '';
        if (!content.includes('-----BEGIN PGP MESSAGE-----')) {
          throw new BadRequestException('Discussion messages must be OpenPGP v6 encrypted in the browser.');
        }
        let digest: string;
        let recipientFingerprints: string[];
        try {
          const envelope = parseOpenPgpV6EncryptedMessage(content);
          digest = envelope.seipdv2BodySha256;
          recipientFingerprints = envelope.recipientFingerprints;
        } catch {
          throw new BadRequestException('Discussion message must contain an OpenPGP v6 PKESK and SEIPDv2 envelope.');
        }
        if (body.lane !== 'REVIEWER_INTERNAL' && body.lane !== 'RESEARCHER_ORG') {
          throw new BadRequestException('Discussion lane must be explicitly selected.');
        }
        const lane = body.lane;
        const allowedRecipientGroups: string[][] = [];
        const addKeyRecipients = (armor: string) => {
          const info = extractOpenPgpV6KeyFingerprintsFromArmor(armor);
          const encryptionFingerprints = info.subkeyFingerprints.length
            ? info.subkeyFingerprints
            : [info.primaryFingerprint];
          allowedRecipientGroups.push(encryptionFingerprints);
        };
        if (report.program.recoveryPublicKey) {
          addKeyRecipients(report.program.recoveryPublicKey);
        }
        const activeDefenders = await tx.programDefender.findMany({
          where: { programId: report.programId, organizationId, isActive: true },
          select: {
            user: { select: { keys: { where: { isActive: true }, select: { publicKeyArmor: true } } } },
          },
        });
        for (const defender of activeDefenders) {
          for (const key of defender.user?.keys ?? []) {
            if (key.publicKeyArmor) {
              addKeyRecipients(key.publicKeyArmor);
            }
          }
        }
        if (lane === 'RESEARCHER_ORG') {
          if (!report.guestPublicKey) throw new BadRequestException('Researcher-lane message requires the report guest key.');
          addKeyRecipients(report.guestPublicKey);
        }
        const actualRecipients = new Set(recipientFingerprints);
        if (
          allowedRecipientGroups.length === 0 ||
          actualRecipients.size !== recipientFingerprints.length ||
          actualRecipients.size !== allowedRecipientGroups.length ||
          [...actualRecipients].some((fingerprint) => !allowedRecipientGroups.some((group) => group.includes(fingerprint))) ||
          allowedRecipientGroups.some((group) => !group.some((fingerprint) => actualRecipients.has(fingerprint)))
        ) {
          throw new BadRequestException('Discussion message recipient fingerprints do not match the selected lane and current program key set.');
        }
        const actorType = 'DEFENDER';
        const senderUserId = body.userId || null;

        const created = await tx.discussionMessage.create({
          data: {
            reportId: report.id,
            lane,
            senderActorType: actorType,
            senderUserId,
            encryptedBody: content,
            bodySha256: digest,
          },
        });

        const senderUser =
          senderUserId && typeof tx.user?.findUnique === 'function'
            ? await tx.user.findUnique({
                where: { id: senderUserId },
                include: {
                  memberships: { where: { organizationId: report.organizationId } },
                  assignedPrograms: { where: { programId: report.programId } },
                },
              })
            : null;
        const { name: resolvedName, role: resolvedRole } = senderNameAndRole(actorType, senderUser);

        await this.auditService.appendEvent({
          organizationId,
          organizationSlug: report.organization.slug,
          actorType: 'DEFENDER',
          actorUserId: senderUserId,
          actorRoleCategory: resolvedRole,
          action: 'DISCUSSION_MESSAGE_POSTED',
          targetEntityType: 'DISCUSSION_MESSAGE',
          targetEntityId: created.id,
          reportId: report.id,
          evidencePayloadSha256: digest,
        }, tx as unknown as Prisma.TransactionClient);
        // FR-5.6: internal notes reach the team only; a message to the researcher reaches them too.
        await notifyUsers(
          tx,
          { organizationId, reportId: report.id, eventType: 'TEAM_MESSAGE', displayId: report.displayId, operationalLabel: report.operationalLabel },
          [report.assignedDefenderId, ...(lane === 'RESEARCHER_ORG' ? [report.hunterId] : [])],
          senderUserId,
        );

        const displayId = report.displayId || reportId;
        return {
          success: true,
          message: {
            id: created.id,
            reportId: displayId,
            reportDisplayId: displayId,
            reportUuid: report.id,
            reportTitle: report.titleCiphertext,
            senderName: resolvedName,
            senderRole: resolvedRole,
            senderActorType: actorType,
            lane,
            content,
            createdAt: (created.createdAt ?? new Date()).toISOString(),
            isEncrypted: true,
          },
        };
      });
    } catch (err: unknown) {
      if (err instanceof HttpException || quotaCodeFromError(err)) throw err;
      this.logger.warn(`Failed to save discussion in DB: ${err instanceof Error ? err.message : String(err)}`);
      throw new InternalServerErrorException('Failed to persist discussion message.');
    }
  }

  async assignDefender(
    reportId: string,
    body: any,
    organizationId: string,
    actorUserId: string | null = null,
  ): Promise<{ success: boolean; report: any }> {
    try {
      return await this.runWithTenant(organizationId, async (tx) => {
        const report = await this.findReportInTx(tx, reportId, organizationId);
        if (!report) {
          throw new NotFoundException(`Report ${reportId} not found.`);
        }

        let targetUserId = body.defenderId;
        if (!targetUserId && body.defenderEmail) {
          const user = await tx.user.findUnique({
            where: { email: body.defenderEmail.toLowerCase().trim() },
          });
          if (user) targetUserId = user.id;
        }

        let updated = report;
        if (targetUserId) {
          const assigneeMembership = await tx.userMembership.findFirst({
            where: { userId: targetUserId, organizationId, status: 'ACTIVE' },
            select: { userId: true } satisfies Prisma.UserMembershipSelect,
          });
          if (!assigneeMembership) {
            throw new ForbiddenException('Assigned defender must be an active member of this organization.');
          }
          updated = await tx.report.update({
            where: { id: report.id },
            data: { assignedDefenderId: targetUserId },
            include: { program: true, assignedDefender: true },
          });
          await this.auditService.appendEvent({
            organizationId,
            organizationSlug: report.organization?.slug ?? organizationId,
            actorType: 'DEFENDER',
            actorUserId,
            action: 'REPORT_ASSIGNED',
            targetEntityType: 'USER',
            targetEntityId: targetUserId,
            reportId: report.id,
          }, tx as unknown as Prisma.TransactionClient);
          await notifyUsers(
            tx,
            { organizationId, reportId: report.id, eventType: 'REPORT_ASSIGNED', displayId: report.displayId, operationalLabel: report.operationalLabel },
            [targetUserId],
            actorUserId,
          );
        }

        const assignedName = updated.assignedDefender
          ? updated.assignedDefender.fullName || updated.assignedDefender.email
          : body.defenderName || 'Unassigned';

        return {
          success: true,
          report: {
            id: updated.id,
            reportId: `REP-${updated.id.substring(0, 8).toUpperCase()}`,
            assignedDefender: assignedName,
            assignedDefenderId: updated.assignedDefenderId,
            assignedDefenderEmail: updated.assignedDefender?.email,
          },
        };
      });
    } catch (err: unknown) {
      if (err instanceof HttpException || quotaCodeFromError(err)) throw err;
      this.logger.warn(`Failed to assign defender: ${err instanceof Error ? err.message : String(err)}`);
      throw new InternalServerErrorException('Failed to assign defender.');
    }
  }

  async getRemediation(reportId: string, organizationId: string): Promise<any> {
    try {
      return await this.runWithTenant(organizationId, async (tx) => {
        const report = await this.findReportInTx(tx, reportId, organizationId);
        if (!report) return null;
        const records = await tx.remediationRecord.findMany({
          where: { reportId: report.id },
          orderBy: { attemptNo: 'desc' },
          include: { retests: true },
        });
        const attempts = records.map((record) => ({
          id: record.id,
          attemptNo: record.attemptNo,
          status: record.status,
          evidenceType: record.evidenceType,
          commitSha: record.commitSha,
          targetBranch: record.targetBranch,
          verifiedBranchHeadSha: record.verifiedBranchHeadSha ?? null,
          githubSignatureVerified: record.githubSignatureVerified ?? null,
          deploymentEnv: record.deploymentEnv,
          deployedVersion: record.deployedVersion,
          deployedAt: record.deployedAt?.toISOString() || null,
          createdAt: record.createdAt?.toISOString() ?? null,
          configHash: record.configHash ?? null,
          configArtifactCiphertext: record.configArtifactCiphertext ?? null,
          remediationNotesCiphertext: record.remediationNotesCiphertext ?? null,
          retests: record.retests || [],
        }));
        // The newest attempt, plus every attempt so far (G-10).
        return attempts[0] ? { ...attempts[0], attempts } : null;
      });
    } catch (err: unknown) {
      if (err instanceof HttpException || quotaCodeFromError(err)) throw err;
      this.logger.warn(`Failed to load remediation: ${err instanceof Error ? err.message : String(err)}`);
      throw new InternalServerErrorException('Failed to load remediation record.');
    }
  }

  /** FR-6.1 remediation attempt write (propose, update evidence, record deployment), audited in the same tx. */
  async postRemediation(
    reportId: string,
    body: any,
    organizationId: string,
    actorUserId: string | null = null,
  ): Promise<{ success: boolean; remediation: any }> {
    try {
      const proof = await this.proveFixCommit(reportId, body, organizationId);
      return await this.runWithTenant(organizationId, async (tx) => {
        const report = await this.findReportInTx(tx, reportId, organizationId);
        if (!report) throw new NotFoundException(`Report ${reportId} not found.`);
        const record = await saveRemediationRecord(tx as unknown as Prisma.TransactionClient, this.auditService, {
          report, organizationId, actorUserId, body, proof,
        });
        return { success: true, remediation: record };
      });
    } catch (err: unknown) {
      if (err instanceof HttpException || quotaCodeFromError(err)) throw err;
      this.logger.warn(`Failed to save remediation in DB: ${err instanceof Error ? err.message : String(err)}`);
      throw new InternalServerErrorException('Failed to persist remediation.');
    }
  }

  /** FR-6.2: asks GitHub about a newly named commit, between two short transactions so none stays open meanwhile. */
  private async proveFixCommit(reportId: string, body: any, organizationId: string) {
    const isConfig = body.evidenceType === 'CONFIG_INFRASTRUCTURE' || body.evidenceType === 'CONFIG_SNAPSHOT';
    if (isConfig || !/^[0-9a-f]{7,40}$/i.test(body.commitSha?.trim() || '')) return null;
    const active = await this.runWithTenant(organizationId, async (tx) => {
      const report = await this.findReportInTx(tx, reportId, organizationId);
      if (!report) throw new NotFoundException(`Report ${reportId} not found.`);
      // In any other state, or with a deployment before a proposal, the write below is refused anyway.
      if (report.state === 'ACCEPTED') return body.status === 'DEPLOYED' ? undefined : null;
      if (report.state !== 'FIX_PROPOSED') return undefined;
      return tx.remediationRecord.findUnique({ where: { reportId_attemptNo: { reportId: report.id, attemptNo: report.remediationAttemptNo } } });
    });
    if (active === undefined || !needsCommitProof(body, active)) return null;
    const token = body.githubToken?.trim() || (await decryptStoredGithubPat(this.prisma, organizationId));
    const repoName = body.repoName?.trim() || (await loadOrgGithubConfig(this.prisma, this.logger, organizationId))?.selectedRepo;
    return proveCommit({ repoName, commitSha: body.commitSha.trim(), targetBranch: body.targetBranch, token });
  }

  async getOrgGithub(orgId: string, userId: string): Promise<any> {
    if (!orgId || !UUID_RE.test(orgId)) return null;
    // Defenders pick a commit and run the check, so they may read which repository is connected (G-08).
    await this.assertOrganizationRole(userId, orgId, ['ORG_OWNER', 'ORG_ADMIN', 'ORG_DEFENDER']);
    return loadOrgGithubConfig(this.prisma, this.logger, orgId);
  }

  async saveOrgGithub(orgId: string, body: any, userId: string): Promise<{ success: boolean; config: any }> {
    if (!UUID_RE.test(orgId || '')) {
      throw new BadRequestException('A valid organization id is required.');
    }
    // FR-6.4: only ORG_OWNER (with step-up, enforced by the route) may configure or rotate the PAT.
    await this.assertOrganizationRole(userId, orgId, ['ORG_OWNER']);
    return persistOrgGithubConfig(this.prisma, this.logger, orgId, body);
  }

  /** Decrypts the organization's stored AES-256-GCM GitHub PAT strictly server-side inside RLS tenant context. */
  async resolveStoredGithubPat(orgId: string, userId: string): Promise<string | null> {
    await this.assertOrganizationRole(userId, orgId, ['ORG_OWNER', 'ORG_ADMIN', 'ORG_DEFENDER']);
    return decryptStoredGithubPat(this.prisma, orgId);
  }

  /** Verifies a GitHub commit server-side using the stored AES-256-GCM PAT (fails closed on resolver/RLS errors). */
  async verifyOrgGithubCommit(orgId: string, userId: string, body: VerifyGithubCommitInput) {
    // Membership is required whether or not the caller supplies their own token: the route is
    // organization-scoped and must not act as an open GitHub proxy for non-members.
    await this.assertOrganizationRole(userId, orgId, ['ORG_OWNER', 'ORG_ADMIN', 'ORG_DEFENDER']);
    return verifyGithubCommitWithStoredPat(this.prisma, orgId, body);
  }

  private async assertOrganizationRole(userId: string, organizationId: string, roles: string[]): Promise<void> {
    if (!organizationId || !UUID_RE.test(organizationId)) {
      throw new ForbiddenException('Active organization membership with the required role is required.');
    }
    const membership = await this.runWithTenant(organizationId, (tx) =>
      tx.userMembership.findFirst({
        where: { userId, organizationId, status: 'ACTIVE', role: { in: roles as any } },
        select: { userId: true } satisfies Prisma.UserMembershipSelect,
      }),
    );
    if (!membership) {
      throw new ForbiddenException('Active organization membership with the required role is required.');
    }
  }
}
