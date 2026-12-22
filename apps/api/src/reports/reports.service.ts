import {
  InternalServerErrorException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service.js';
import { markQuotaPriority0 } from '../database/quota-errors.js';
import { CapacityDeadlinePausedException, runResearcherResponseOrPause } from '../database/capacity-pause.js';
import { CvssService } from '../cvss/cvss.service.js';
import { AuditService } from '../audit/audit.service.js';
import { SubmitReportDto } from './dto/submit-report.dto.js';
import { CreateSubmissionSessionDto } from './dto/create-submission-session.dto.js';
import { TransitionReportStateDto } from './dto/transition-report-state.dto.js';
import { AssessCvssDto } from './dto/assess-cvss.dto.js';
import { REOPENABLE_TERMINAL_STATES, validateReportTransition } from './report-fsm.js';
import { assertTransitionCiphertexts, lockDuplicatePair, recordTransitionSideEffects } from './transition-side-effects.js';
import { slaRemediationDueFor, slaTriageDueFor } from './sla-policy.js';
import { computeOpenPgpV6FingerprintFromArmor } from '../keys/keys.service.js';
import {
  encryptGuestCredentialsToPublicKey,
  extractOpenPgpV6KeyFingerprintsFromArmor,
  parseOpenPgpV6EncryptedMessage,
  verifyCloudflareTurnstile,
} from '../crypto/openpgp-envelope.helper.js';
import { ActorType, MembershipRole, Prisma, ReportState, SubmissionSessionStatus } from '@prisma/client';
import { notifyUsers } from '../notifications/inbox.js';
import { enqueueTeamSlack } from '../notifications/team-slack.js';
import { assertProgramAccepts, programWhereFor } from './program-access.js';
import { remediationEvidence, type RemediationEvidence } from './researcher-actions.js';

const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

const REMEDIATION_CLOSURES: Record<string, { fixConfirmed: boolean; remediationStatus: 'VERIFIED' | 'FAILED' }> = {
  [`${ReportState.RETEST_PENDING}->${ReportState.VERIFIED_INTERNAL}`]: { fixConfirmed: true, remediationStatus: 'VERIFIED' },
  [`${ReportState.RETEST_PENDING}->${ReportState.VERIFIED_RESEARCHER}`]: { fixConfirmed: true, remediationStatus: 'VERIFIED' },
  [`${ReportState.RETEST_PENDING}->${ReportState.ACCEPTED}`]: { fixConfirmed: false, remediationStatus: 'FAILED' },
};
const SUBMISSION_SESSION_TTL_MS = 30 * 60 * 1000;

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cvssService: CvssService,
    @Optional() private readonly auditService?: AuditService,
  ) {}

  /**
   * Report writes are audited in the same transaction (FR-8.5b). Without the audit ledger the write
   * is refused before any transaction opens, so a wiring regression cannot commit unaudited changes.
   */
  private requireAudit(): AuditService {
    if (!this.auditService) {
      throw new InternalServerErrorException('Audit ledger is unavailable; report write refused.');
    }
    return this.auditService;
  }

  /**
   * Validates Cloudflare Turnstile once outside any DB transaction and mints a 30-minute
   * single-use SubmissionSession row inside RLS tenant context (FR-3.5a / BYP-003).
   */
  async createSubmissionSession(dto: CreateSubmissionSessionDto, remoteIp?: string, loginToken?: string) {
    await verifyCloudflareTurnstile(dto.turnstileToken, remoteIp);
    const hunterId = await this.resolveHunterId(loginToken);

    const sessionToken = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + SUBMISSION_SESSION_TTL_MS);

    const created = await this.runWithTenant(dto.organizationId, async (tx) => {
      const program = await tx.program.findFirst({
        where: programWhereFor(dto.programId, dto.organizationId, hunterId),
        include: { organization: { select: { id: true, slug: true, onboardingCompletedAt: true } } },
      });
      if (!program || !program.organization?.onboardingCompletedAt) {
        throw new NotFoundException(`Public bounty program '${dto.programId}' is unavailable.`);
      }
      assertProgramAccepts(program);
      const session = await tx.submissionSession.create({
        data: {
          organizationId: dto.organizationId,
          programId: dto.programId,
          sessionToken,
          status: SubmissionSessionStatus.OPEN,
          expiresAt,
        },
        select: { id: true, sessionToken: true, expiresAt: true, organizationId: true, programId: true },
      });
      return { session, recipientSetVersion: program.recipientSetVersion };
    });

    return {
      sessionId: created.session.id,
      sessionToken: created.session.sessionToken,
      expiresAt: created.session.expiresAt.toISOString(),
      organizationId: created.session.organizationId,
      programId: created.session.programId,
      recipientSetVersion: created.recipientSetVersion,
    };
  }

  /** The signed-in person behind an optional session cookie, or null for a guest. */
  private async resolveHunterId(sessionToken?: string): Promise<string | null> {
    if (!sessionToken?.trim() || typeof this.prisma.session?.findUnique !== 'function') return null;
    const tokenHash = createHash('sha256').update(sessionToken.trim()).digest('hex');
    const session = await this.prisma.session.findUnique({ where: { tokenHash }, select: { userId: true, expiresAt: true } });
    return session && session.expiresAt > new Date() ? session.userId : null;
  }

  /**
   * Submits an encrypted vulnerability report enforcing UC-01 / FR-1.5a / FR-1.6 / FR-3.3a / BYP-003:
   * Turnstile-backed SubmissionSession consumption, CoI block, OpenPGP v6 PKESK+SEIPDv2 recipient
   * verification, CVSS 3.1 calculation, and encrypted guest credentials with zero plaintext token cache.
   */
  async submitReport(dto: SubmitReportDto, sessionToken?: string) {
    this.requireAudit();
    // 1. Resolve optional authenticated hunter session (never trust spoofed body hunterId)
    const resolvedHunterId = await this.resolveHunterId(sessionToken);
    if (dto.hunterId && dto.hunterId !== resolvedHunterId) {
      throw new ForbiddenException('Authenticated hunter session is required and must match hunterId.');
    }

    // 2. Pure-CPU OpenPGP v6 envelope validation & SEIPDv2 SHA-256 verification (outside DB tx)
    const titleEnvelope = parseOpenPgpV6EncryptedMessage(dto.titleCiphertext);
    const payloadEnvelope = parseOpenPgpV6EncryptedMessage(dto.encryptedPayload);
    if (payloadEnvelope.seipdv2BodySha256 !== dto.payloadBodySha256.toLowerCase()) {
      throw new BadRequestException('payloadBodySha256 does not match the OpenPGP v6 SEIPDv2 ciphertext body.');
    }

    const isGuest = !resolvedHunterId;
    let guestKeyFingerprints: string[] = [];
    // FR-3.3a: a registered researcher's own key is resolved and checked inside the transaction, after CoI.
    let submitterKey: { id: string; publicKeyArmor: string } | null = null;
    if (isGuest) {
      if (!dto.guestPublicKey?.trim()) {
        throw new BadRequestException('Guest submissions require an ephemeral RFC 9580 OpenPGP v6 public key.');
      }
      computeOpenPgpV6FingerprintFromArmor(dto.guestPublicKey);
      guestKeyFingerprints = extractOpenPgpV6KeyFingerprintsFromArmor(dto.guestPublicKey).allFingerprints;
      if (
        !guestKeyFingerprints.some((fp) => titleEnvelope.recipientFingerprints.includes(fp)) ||
        !guestKeyFingerprints.some((fp) => payloadEnvelope.recipientFingerprints.includes(fp))
      ) {
        throw new BadRequestException('Encrypted report payloads must include the guest ephemeral public key as a v6 PKESK recipient.');
      }
    }

    // 3. Evaluate CVSS 3.1 calculation engine (pure CPU, outside DB transaction)
    let cvssScore: Prisma.Decimal | null = null;
    let cvssSuggested: Prisma.Decimal | null = null;
    let calculatedTelemetry: any = null;
    if (dto.cvssVector) {
      try {
        const cvssResult = this.cvssService.calculate({ vector: dto.cvssVector });
        cvssScore = new Prisma.Decimal(cvssResult.baseScore);
        cvssSuggested = new Prisma.Decimal(cvssResult.baseScore);
        calculatedTelemetry = cvssResult;
      } catch (err: any) {
        throw new BadRequestException(`CVSS 3.1 calculation engine rejected vector: ${err.message}`);
      }
    }

    const requestDigestSha256 = createHash('sha256')
      .update(
        JSON.stringify({
          organizationId: dto.organizationId,
          programId: dto.programId,
          recipientSetVersion: dto.recipientSetVersion,
          assetScope: dto.assetScope,
          operationalLabel: dto.operationalLabel,
          titleCiphertext: dto.titleCiphertext,
          encryptedPayload: dto.encryptedPayload,
          payloadBodySha256: dto.payloadBodySha256.toLowerCase(),
          cvssVector: dto.cvssVector ?? null,
          guestPublicKey: dto.guestPublicKey ?? null,
          hunterId: resolvedHunterId,
        }),
      )
      .digest('hex');

    // 4. Pre-generate guest credentials & encrypt to guestPublicKey (outside DB tx, zero plaintext cache)
    const reportId = randomUUID();
    const guestActorId = isGuest ? randomUUID() : null;
    let guestTokenHash: string | null = null;
    let encryptedGuestCredentialsArmored: string | null = null;
    if (isGuest && guestActorId && dto.guestPublicKey) {
      const accessToken = randomBytes(32).toString('hex');
      guestTokenHash = createHash('sha256').update(accessToken).digest('hex');
      encryptedGuestCredentialsArmored = await encryptGuestCredentialsToPublicKey(dto.guestPublicKey, {
        report_id: reportId,
        guest_actor_id: guestActorId,
        access_token: accessToken,
      });
    }

    // 5. Atomic tenant-scoped SubmissionSession consumption, CoI check, recipient check & report persistence
    const outcome = await this.runWithTenant(dto.organizationId, async (tx) => {
      // Conflict-of-Interest enforcement (Table 2.2 / FR-1.2a / BYP-003)
      if (resolvedHunterId && typeof tx.userMembership?.findFirst === 'function') {
        const ownMembership = await tx.userMembership.findFirst({
          where: { organizationId: dto.organizationId, userId: resolvedHunterId, status: 'ACTIVE' },
          select: { userId: true },
        });
        if (ownMembership) {
          throw new ForbiddenException(
            'CONFLICT_OF_INTEREST: Active organization members cannot submit vulnerability reports to their own organization.',
          );
        }
      }
      // A registered researcher's submission must be encrypted to their own active key; it becomes the
      // report's researcher key for every later Class B write (DEC-032).
      if (!isGuest) {
        if (dto.guestPublicKey?.trim()) {
          throw new BadRequestException('Signed-in researchers submit with their registered key, not a guest key.');
        }
        submitterKey = await tx.userKey.findFirst({
          where: { userId: resolvedHunterId!, isActive: true },
          orderBy: { createdAt: 'desc' },
          select: { id: true, publicKeyArmor: true },
        });
        if (!submitterKey) {
          throw new BadRequestException('Add an encryption key in Settings before submitting as a signed-in researcher.');
        }
        const submitterFps = extractOpenPgpV6KeyFingerprintsFromArmor(submitterKey.publicKeyArmor).allFingerprints;
        if (
          !submitterFps.some((fp) => titleEnvelope.recipientFingerprints.includes(fp)) ||
          !submitterFps.some((fp) => payloadEnvelope.recipientFingerprints.includes(fp))
        ) {
          throw new BadRequestException('Encrypted report payloads must include your registered public key as a v6 PKESK recipient.');
        }
      }

      // Single-use SubmissionSession verification & idempotent retry handling (FR-3.5a)
      const subSession = await tx.submissionSession.findFirst({
        where: {
          sessionToken: dto.submissionSessionToken,
          organizationId: dto.organizationId,
          programId: dto.programId,
        },
      });
      if (!subSession) {
        throw new BadRequestException('INVALID_SUBMISSION_SESSION: Valid Turnstile submission session token is required.');
      }
      if (subSession.expiresAt <= new Date()) {
        throw new BadRequestException('SUBMISSION_SESSION_EXPIRED: Submission session has expired. Complete Turnstile again.');
      }
      if (subSession.status === SubmissionSessionStatus.CONSUMED) {
        if (subSession.requestDigestSha256 === requestDigestSha256 && subSession.cachedResponseJson) {
          return { cached: true as const, response: JSON.parse(subSession.cachedResponseJson) };
        }
        throw new ConflictException('SUBMISSION_SESSION_ALREADY_CONSUMED: Submission session token has already been used.');
      }
      if (subSession.status !== SubmissionSessionStatus.OPEN) {
        throw new ConflictException('SUBMISSION_SESSION_NOT_OPEN: Submission session is no longer open.');
      }

      const foundProgram = await tx.program.findFirst({
        where: programWhereFor(dto.programId, dto.organizationId, resolvedHunterId),
        include: {
          organization: { select: { id: true, name: true, slug: true, onboardingCompletedAt: true } },
        },
      });
      if (!foundProgram || !foundProgram.organization?.onboardingCompletedAt) {
        throw new NotFoundException(`Public bounty program '${dto.programId}' is unavailable.`);
      }
      assertProgramAccepts(foundProgram);
      if (foundProgram.recipientSetVersion !== dto.recipientSetVersion) {
        throw new ConflictException(
          `STALE_RECIPIENT_SET_VERSION: Expected recipient_set_version=${foundProgram.recipientSetVersion}, got ${dto.recipientSetVersion}.`,
        );
      }

      // Verify program recovery key & active defender keys are present in PKESK recipients (FR-3.3a)
      if (!foundProgram.recoveryPublicKey || foundProgram.recoveryPublicKey === 'PENDING_BROWSER_KEY_GENERATION') {
        throw new BadRequestException('Program has not configured an active RFC 9580 v6 Master Recovery Key.');
      }
      const recoveryFps = extractOpenPgpV6KeyFingerprintsFromArmor(foundProgram.recoveryPublicKey).allFingerprints;
      if (
        !recoveryFps.some((fp) => titleEnvelope.recipientFingerprints.includes(fp)) ||
        !recoveryFps.some((fp) => payloadEnvelope.recipientFingerprints.includes(fp))
      ) {
        throw new BadRequestException('Encrypted report payloads must include the program Master Recovery Key as a v6 PKESK recipient.');
      }

      const activeDefenders =
        typeof tx.programDefender?.findMany === 'function'
          ? await tx.programDefender.findMany({
              where: { programId: dto.programId, organizationId: dto.organizationId, isActive: true },
              select: {
                userId: true,
                user: {
                  select: {
                    keys: { where: { isActive: true }, select: { fingerprint: true, publicKeyArmor: true }, take: 5 },
                  },
                },
              },
            })
          : [];

      for (const def of activeDefenders) {
        const defKeys = def.user?.keys ?? [];
        if (defKeys.length === 0) continue;
        const defFps = defKeys.flatMap((k) =>
          k.publicKeyArmor ? extractOpenPgpV6KeyFingerprintsFromArmor(k.publicKeyArmor).allFingerprints : [k.fingerprint],
        );
        if (
          !defFps.some((fp) => titleEnvelope.recipientFingerprints.includes(fp)) ||
          !defFps.some((fp) => payloadEnvelope.recipientFingerprints.includes(fp))
        ) {
          throw new BadRequestException('Encrypted report payloads are missing an active program defender v6 PKESK recipient.');
        }
      }

      const persisted = await tx.report.create({
        data: {
          id: reportId,
          organizationId: dto.organizationId,
          programId: dto.programId,
          hunterId: resolvedHunterId,
          guestActorId,
          guestTokenHash,
          guestPublicKey: isGuest ? dto.guestPublicKey : submitterKey!.publicKeyArmor,
          submitterKeyId: submitterKey?.id ?? null,
          state: ReportState.NEW,
          operationalLabel: dto.operationalLabel,
          assetScope: dto.assetScope,
          titleCiphertext: dto.titleCiphertext,
          encryptedPayload: dto.encryptedPayload,
          payloadBodySha256: dto.payloadBodySha256.toLowerCase(),
          // Encrypted for the recipient set checked above (STALE_RECIPIENT_SET_VERSION otherwise).
          reportRecipientVersion: foundProgram.recipientSetVersion,
          cvssVector: dto.cvssVector ?? null,
          cvssScore,
          cvssSuggested,
          slaTriageDue: slaTriageDueFor(cvssScore ?? cvssSuggested, new Date()),
        },
        select: {
          id: true,
          displayId: true,
          organizationId: true,
          programId: true,
          guestPublicKey: true,
          guestActorId: true,
          state: true,
          operationalLabel: true,
          assetScope: true,
          cvssVector: true,
          cvssScore: true,
          cvssSuggested: true,
          createdAt: true,
        },
      });

      // Snapshot active program defenders into REPORT_RECIPIENT (FR-3.3a)
      if (typeof tx.reportRecipient?.createMany === 'function' && activeDefenders.length > 0) {
        const recipientRows = activeDefenders.map((def) => ({
          reportId: persisted.id,
          userId: def.userId,
          keyFingerprint: def.user?.keys?.[0]?.fingerprint || 'PENDING_KEY_ROTATION',
          recipientLane: 'CLASS_C',
          wrappedSessionKey: 'PKESK_EMBEDDED_IN_MESSAGE',
        }));
        await tx.reportRecipient.createMany({ data: recipientRows });
      }

      const responsePayload = {
        success: true,
        report: persisted,
        organization: {
          id: foundProgram.organization.id,
          name: foundProgram.organization.name,
          slug: foundProgram.organization.slug,
        },
        cvssTelemetry: calculatedTelemetry,
        ...(isGuest
          ? {
              guestActorId,
              encryptedGuestCredentialsArmored,
            }
          : {}),
      };

      // Atomically consume SubmissionSession; cachedResponseJson NEVER contains plaintext access_token (FR-1.6b)
      const consumed = await tx.submissionSession.updateMany({
        where: { id: subSession.id, status: SubmissionSessionStatus.OPEN },
        data: {
          status: SubmissionSessionStatus.CONSUMED,
          requestDigestSha256,
          reportId: persisted.id,
          cachedResponseJson: JSON.stringify(responsePayload),
        },
      });
      if (consumed.count !== 1) {
        throw new ConflictException('SUBMISSION_SESSION_ALREADY_CONSUMED: Concurrent session consumption detected.');
      }

      // Append REPORT_SUBMITTED in the exact same atomic DB transaction (step 6: organization_audit_heads)
      {
        await this.requireAudit().appendEvent(
          {
            organizationId: dto.organizationId,
            organizationSlug: foundProgram.organization.slug,
            reportId: persisted.id,
            actorType: isGuest ? ActorType.GUEST : ActorType.HUNTER,
            actorUserId: resolvedHunterId,
            actorGuestActorId: guestActorId,
            action: 'REPORT_SUBMITTED',
            targetEntityType: 'REPORT',
            targetEntityId: persisted.id,
            operationalLabel: dto.operationalLabel,
            fromState: null,
            toState: ReportState.NEW,
          },
          tx,
        );
      }
      // BR-5.3: tell the team channel a report arrived (Class A only), when a webhook is configured.
      {
        await enqueueTeamSlack(tx, {
          organizationId: dto.organizationId,
          reportId: persisted.id,
          eventType: 'REPORT_SUBMITTED',
          displayId: persisted.displayId,
          operationalLabel: dto.operationalLabel,
          toState: 'NEW',
        });
        await notifyUsers(
          tx,
          {
            organizationId: dto.organizationId,
            reportId: persisted.id,
            eventType: 'REPORT_SUBMITTED',
            displayId: persisted.displayId,
            operationalLabel: dto.operationalLabel,
            toState: 'NEW',
          },
          activeDefenders.map((d) => d.userId),
        );
      }

      return { cached: false as const, program: foundProgram, createdReport: persisted, response: responsePayload };
    });

    if (outcome.cached) {
      return outcome.response;
    }

    this.logger.log(
      `Report submitted [${outcome.createdReport.id}] (${isGuest ? 'GUEST' : 'HUNTER'}) with score [${outcome.createdReport.cvssScore ?? 'UNSCORED'}] for org [${outcome.program.organization.slug}].`,
    );

    return outcome.response;
  }

  private async runWithTenant<T>(
    organizationId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    // No fallback to the root client: running without tenant context would bypass FORCE RLS
    // (audit #90 F3). PrismaService always provides withTenantContext.
    return this.prisma.withTenantContext(organizationId, fn);
  }

  /**
   * Retrieves a single vulnerability report by UUID inside RLS tenant context.
   */
  async getReportById(id: string, organizationId: string | undefined) {
    if (!organizationId) {
      throw new NotFoundException(`Report '${id}' not found.`);
    }

    const report = await this.runWithTenant(organizationId, (tx) =>
      tx.report.findFirst({
        where: { id, organizationId },
        select: {
          id: true,
          organizationId: true,
          programId: true,
          displayId: true,
          state: true,
          stateVersion: true,
          operationalLabel: true,
          assetScope: true,
          cvssVector: true,
          cvssScore: true,
          cvssSuggested: true,
          guestPublicKey: true, // FR-3.3: discussion and retest notes are also encrypted to the researcher
          createdAt: true,
          updatedAt: true,
        },
      }),
    );

    if (!report) {
      throw new NotFoundException(`Report '${id}' not found.`);
    }

    return report;
  }

  /**
   * Lists reports for an organization (fail-closed when organizationId is absent) inside RLS tenant context.
   */
  async listReports(organizationId: string | undefined) {
    if (!organizationId) {
      throw new ForbiddenException('Active organization scope is required to list reports.');
    }
    return this.runWithTenant(organizationId, (tx) =>
      tx.report.findMany({
        where: { organizationId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          state: true,
          operationalLabel: true,
          assetScope: true,
          cvssVector: true,
          cvssScore: true,
          createdAt: true,
        },
      }),
    );
  }

  /**
   * Transitions a report through the deterministic 15-state lifecycle FSM (FR-7.1–FR-7.6)
   * with atomic optimistic `stateVersion` concurrency and hash-chained audit logging.
   */
  async transitionReportState(
    reportId: string,
    organizationId: string,
    organizationSlug: string,
    actor: { userId: string; role?: MembershipRole | string; mfaVerifiedAt?: Date | string | null },
    dto: TransitionReportStateDto,
  ) {
    this.requireAudit();
    const outcome = await this.runWithTenant(organizationId, async (tx) => {
      const report = await tx.report.findFirst({
        where: { id: reportId, organizationId },
        include: { recipients: { where: { userId: actor.userId } } },
      });
      if (!report) {
        throw new NotFoundException(`Report '${reportId}' not found.`);
      }

      // Enforce REPORT_RECIPIENT authorization for defender transitions (SRS FR-1.2b / FR-7.2–FR-7.6)
      const isResearcherSelfAction =
        (dto.targetState === ReportState.WITHDRAWN || dto.targetState === ReportState.VERIFIED_RESEARCHER) &&
        report.hunterId === actor.userId;
      const isOwner = actor.role === MembershipRole.ORG_OWNER;
      const isRecipient = Array.isArray(report.recipients) && report.recipients.length > 0;
      if (!isResearcherSelfAction && !isOwner && !isRecipient) {
        throw new ForbiddenException(
          'Caller must be an authorized REPORT_RECIPIENT or ORG_OWNER to transition this report.',
        );
      }

      if (report.stateVersion !== dto.expectedStateVersion) {
        throw new ConflictException(
          `Report stateVersion mismatch: expected ${dto.expectedStateVersion}, current is ${report.stateVersion}.`,
        );
      }

      // FR-8.4: when the submitting researcher answers a report that is waiting on them and a quota refuses
      // the write, the deadline is paused (and committed) instead of the response being silently lost.
      const pauseState = report.hunterId === actor.userId ? report.state : 'NOT_WAITING_ON_RESEARCHER';
      return runResearcherResponseOrPause(tx, { organizationId, reportId: report.id, reportState: pauseState }, async () => {

      const now = new Date();
      const { action } = validateReportTransition({
        reportId: report.id,
        fromState: report.state,
        toState: dto.targetState,
        actorUserId: actor.userId,
        actorRole: actor.role,
        reportHunterId: report.hunterId,
        mfaVerifiedAt: actor.mfaVerifiedAt,
        retestTimeoutDue: report.retestTimeoutDue,
        infoTimeoutDue: report.infoTimeoutDue,
        capacityDeadlinePaused: report.capacityDeadlinePaused,
        rejectionCode: dto.rejectionCode,
        rejectionReasonCiphertext: dto.rejectionReasonCiphertext,
        duplicateOfReportId: dto.duplicateOfReportId,
        riskRationaleCiphertext: dto.riskRationaleCiphertext,
        riskReviewDate: dto.riskReviewDate,
        auditJustificationCiphertext: dto.auditJustificationCiphertext,
        verificationNotesCiphertext: dto.verificationNotesCiphertext,
        verifierAuthoredFix: dto.verifierAuthoredFix,
        now,
      });
      assertTransitionCiphertexts(dto);
      if (
        action === 'RETEST_FAILED' ||
        dto.targetState === ReportState.WITHDRAWN ||
        REOPENABLE_TERMINAL_STATES.has(dto.targetState) ||
        (report.state === ReportState.NEED_MORE_INFO && dto.targetState === ReportState.TRIAGING)
      ) {
        await markQuotaPriority0(tx);
      }

      const updateData: Prisma.ReportUncheckedUpdateManyInput = {
        state: dto.targetState,
        stateVersion: { increment: 1 },
      };

      if (dto.targetState === ReportState.NEED_MORE_INFO) {
        updateData.infoTimeoutDue = new Date(now.getTime() + FOURTEEN_DAYS_MS);
      } else if (report.state === ReportState.NEED_MORE_INFO && dto.targetState === ReportState.TRIAGING) {
        updateData.infoTimeoutDue = null;
        updateData.capacityDeadlinePaused = false;
        updateData.capacityPausedAt = null;
      }
      if (dto.targetState === ReportState.ACCEPTED && !report.slaRemediationDue) {
        // FR-5.4: the fix clock starts at acceptance and is not restarted by later re-acceptance.
        updateData.slaRemediationDue = slaRemediationDueFor(report.cvssScore ?? report.cvssSuggested, now);
      }
      // FR-6.1a/c: the lifecycle is bound to the active numbered attempt.
      if (report.state === ReportState.ACCEPTED && dto.targetState === ReportState.FIX_PROPOSED) {
        const proposed = await tx.remediationRecord.findFirst({
          where: { reportId: report.id, attemptNo: report.remediationAttemptNo, status: 'PROPOSED' },
          select: { id: true },
        });
        if (!proposed) throw new BadRequestException('Propose a numbered remediation attempt before moving to FIX_PROPOSED.');
      }
      if (report.state === ReportState.FIX_PROPOSED && dto.targetState === ReportState.ACCEPTED) {
        // Cancelling the proposal retires the open attempt; the next proposal is attempt N+1.
        await tx.remediationRecord.updateMany({
          where: { reportId: report.id, status: { in: ['PROPOSED', 'DEPLOYED'] } },
          data: { status: 'SUPERSEDED' },
        });
      }
      if (dto.targetState === ReportState.RETEST_PENDING) {
        const deployedAttempt = dto.remediationRecordId
          ? await tx.remediationRecord.findFirst({
              where: { id: dto.remediationRecordId, reportId: report.id },
              select: { id: true, attemptNo: true, status: true, deployedAt: true, deploymentEnv: true },
            })
          : null;
        if (
          !deployedAttempt ||
          deployedAttempt.status !== 'DEPLOYED' ||
          deployedAttempt.attemptNo !== report.remediationAttemptNo ||
          !deployedAttempt.deployedAt ||
          !deployedAttempt.deploymentEnv
        ) {
          throw new BadRequestException('Retest must be requested for the active attempt after its deployment is recorded (FR-6.1c).');
        }
        updateData.retestTimeoutDue = new Date(now.getTime() + FOURTEEN_DAYS_MS);
      }
      if (dto.targetState === ReportState.REJECTED_INVALID) {
        updateData.rejectionCode = dto.rejectionCode;
        updateData.rejectionReasonCiphertext = dto.rejectionReasonCiphertext;
      }
      if (dto.targetState === ReportState.DUPLICATE && dto.duplicateOfReportId) {
        updateData.duplicateOfReportId = await lockDuplicatePair(tx, organizationId, report.id, dto.duplicateOfReportId);
        if (dto.rejectionReasonCiphertext) updateData.rejectionReasonCiphertext = dto.rejectionReasonCiphertext;
      }
      if (dto.targetState === ReportState.RISK_ACCEPTED) {
        updateData.riskAcceptedByUserId = actor.userId;
        updateData.riskRationaleCiphertext = dto.riskRationaleCiphertext;
        updateData.riskReviewDate = dto.riskReviewDate ? new Date(dto.riskReviewDate) : null;
      }

      // FR-7.2 / FR-7.4: remediation closures bind to the active, deployed remediation attempt and
      // record retest evidence in this same audited transaction (replaces the legacy /retest path).
      const closure = REMEDIATION_CLOSURES[`${report.state}->${dto.targetState}`];
      let boundRemediation: { id: string; attemptNo: number; deploymentEnv: string | null; deployedVersion: string | null; evidence: RemediationEvidence } | null = null;
      if (closure) {
        if (!dto.remediationRecordId) {
          throw new BadRequestException(`${action} requires the remediationRecordId being verified.`);
        }
        const notes = dto.verificationNotesCiphertext ?? '';
        try {
          parseOpenPgpV6EncryptedMessage(notes);
        } catch {
          throw new BadRequestException('verificationNotesCiphertext must be an OpenPGP v6 PKESK + SEIPDv2 message.');
        }
        const rem = await tx.remediationRecord.findFirst({
          where: { id: dto.remediationRecordId, reportId: report.id },
          select: { id: true, attemptNo: true, status: true, deploymentEnv: true, deployedVersion: true, evidenceType: true, commitSha: true, targetBranch: true, configHash: true },
        });
        if (!rem || rem.status !== 'DEPLOYED' || rem.attemptNo !== report.remediationAttemptNo) {
          throw new ConflictException('remediationRecordId is not the active deployed remediation attempt.');
        }
        boundRemediation = { id: rem.id, attemptNo: rem.attemptNo, deploymentEnv: rem.deploymentEnv, deployedVersion: rem.deployedVersion, evidence: remediationEvidence(rem) };
      }

      const updated = await tx.report.updateMany({
        where: {
          id: report.id,
          organizationId,
          state: report.state,
          stateVersion: dto.expectedStateVersion,
        },
        data: updateData,
      });
      if (updated.count !== 1) {
        throw new ConflictException('Report state changed concurrently; reload and retry.');
      }

      if (closure && boundRemediation) {
        const isResearcher = report.hunterId === actor.userId && isResearcherSelfAction;
        await tx.retestEvidence.create({
          data: {
            reportId: report.id,
            remediationRecordId: boundRemediation.id,
            attemptNo: boundRemediation.attemptNo,
            verifierActorType: isResearcher ? ActorType.HUNTER : ActorType.DEFENDER,
            verifierUserId: actor.userId,
            fixConfirmed: closure.fixConfirmed,
            verifierAuthoredFix: dto.targetState === ReportState.VERIFIED_INTERNAL ? dto.verifierAuthoredFix === true : false,
            verificationNotesCiphertext: dto.verificationNotesCiphertext,
          },
        });
        const remUpdated = await tx.remediationRecord.updateMany({
          where: { id: boundRemediation.id, status: 'DEPLOYED' },
          data: { status: closure.remediationStatus },
        });
        if (remUpdated.count !== 1) {
          throw new ConflictException('Remediation attempt changed concurrently; reload and retry.');
        }
      }

      const nextVersion = dto.expectedStateVersion + 1;
      {
        await this.requireAudit().appendEvent(
          {
            organizationId,
            organizationSlug,
            actorType: ActorType.DEFENDER,
            actorUserId: actor.userId,
            actorRoleCategory: String(actor.role ?? 'DEFENDER'),
            action,
            targetEntityType: 'REPORT',
            targetEntityId: report.id,
            reportId: report.id,
            stateVersion: nextVersion,
            operationalLabel: report.operationalLabel,
            cvssVector: report.cvssVector,
            cvssScore: report.cvssScore ? String(report.cvssScore) : null,
            fromState: report.state,
            toState: dto.targetState,
            assetScope: report.assetScope,
            remediationRecordId: boundRemediation?.id ?? null,
            remediationAttemptNo: boundRemediation?.attemptNo ?? null,
            deploymentEnv: boundRemediation?.deploymentEnv ?? null,
            deployedVersion: boundRemediation?.deployedVersion ?? null,
            evidence: boundRemediation?.evidence ?? null,
            justificationSeipdv2Sha256: dto.auditJustificationCiphertext
              ? parseOpenPgpV6EncryptedMessage(dto.auditJustificationCiphertext).seipdv2BodySha256
              : null,
            timestamp: now,
          },
          tx,
        );
      }

      await recordTransitionSideEffects(tx, {
        organizationId,
        reportId: report.id,
        displayId: report.displayId,
        operationalLabel: report.operationalLabel,
        hunterId: report.hunterId,
        programId: report.programId,
        assignedDefenderId: report.assignedDefenderId,
        actorUserId: actor.userId,
        action,
        fromState: report.state,
        toState: dto.targetState,
        stateVersion: nextVersion,
        auditJustificationCiphertext: dto.auditJustificationCiphertext,
        now,
      });

      return {
        success: true,
        reportId: report.id,
        fromState: report.state,
        toState: dto.targetState,
        stateVersion: nextVersion,
        action,
      };
      });
    });
    if (outcome.paused) throw new CapacityDeadlinePausedException(outcome.code);
    return outcome.value;
  }

  /**
   * Authoritatively recalculates CVSS 3.1 vector, appends an immutable CvssAssessmentHistory row
   * (FR-4.4: mandatory Class B explanation + optional Class C notes), and logs an AuditEvent.
   */
  async assessCvss(
    reportId: string,
    organizationId: string,
    organizationSlug: string,
    actorUserId: string,
    dto: AssessCvssDto,
    actorRole?: MembershipRole,
  ) {
    const calculated = this.cvssService.calculate({ vector: dto.vector });
    const scoreDecimal = new Prisma.Decimal(calculated.baseScore);

    this.requireAudit();
    return this.runWithTenant(organizationId, async (tx) => {
      const report = await tx.report.findFirst({
        where: { id: reportId, organizationId },
        include: { recipients: { where: { userId: actorUserId } } },
      });
      if (!report) {
        throw new NotFoundException(`Report '${reportId}' not found.`);
      }
      const isOwner = actorRole === MembershipRole.ORG_OWNER;
      const isRecipient = Array.isArray(report.recipients) && report.recipients.length > 0;
      if (!isOwner && !isRecipient) {
        throw new ForbiddenException(
          'Caller must be an authorized REPORT_RECIPIENT or ORG_OWNER to assess CVSS.',
        );
      }

      const history = await tx.cvssAssessmentHistory.create({
        data: {
          reportId: report.id,
          actorUserId,
          previousVector: report.cvssVector,
          newVector: calculated.vector,
          newScore: scoreDecimal,
          explanationCiphertext: dto.explanationCiphertext,
          internalNotesCiphertext: dto.internalNotesCiphertext ?? null,
          seipdv2BodySha256: dto.seipdv2BodySha256,
        },
      });

      await tx.report.update({
        where: { id: report.id },
        data: {
          cvssVector: calculated.vector,
          cvssScore: scoreDecimal,
        },
      });

      {
        await this.requireAudit().appendEvent(
          {
            organizationId,
            organizationSlug,
            actorType: ActorType.DEFENDER,
            actorUserId,
            action: 'CVSS_ASSESSED',
            targetEntityType: 'REPORT',
            targetEntityId: report.id,
            reportId: report.id,
            stateVersion: report.stateVersion,
            operationalLabel: report.operationalLabel,
            cvssVector: calculated.vector,
            cvssScore: calculated.baseScore,
            fromState: report.state,
            toState: report.state,
            evidencePayloadSha256: dto.seipdv2BodySha256,
            assetScope: report.assetScope,
          },
          tx,
        );
      }

      await notifyUsers(
        tx,
        { organizationId, reportId: report.id, eventType: 'SCORE_CHANGED', displayId: report.displayId, operationalLabel: report.operationalLabel },
        [report.hunterId, report.assignedDefenderId],
        actorUserId,
      );

      return {
        success: true,
        assessmentId: history.id,
        vector: calculated.vector,
        baseScore: calculated.baseScore,
        severity: calculated.severity,
      };
    });
  }
}
