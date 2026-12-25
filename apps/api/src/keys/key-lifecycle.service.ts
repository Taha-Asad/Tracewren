import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActorType, MembershipRole, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';
import { activeTeamKeys, assertRecipientsFitArea, isResearcherVisible } from '../attachments/file-areas.js';
import { AuditService } from '../audit/audit.service.js';
import { computeOpenPgpV6FingerprintFromArmor } from './keys.service.js';
import { RewrapReportDto, RotateRecoveryKeyDto } from './dto/key-lifecycle.dto.js';
import { revokeUserKeyEverywhere } from './key-revocation.js';
import { getRewrapInventory, listPendingRewraps } from './rewrap-inventory.js';

@Injectable()
export class KeyLifecycleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private async runWithTenant<T>(
    organizationId: string,
    fn: (tx: PrismaService) => Promise<T>,
  ): Promise<T> {
    return this.prisma.withTenantContext(organizationId, (tx) =>
      fn(tx as unknown as PrismaService),
    );
  }

  listPendingRewraps(organizationId: string, userId: string, role?: string) {
    return listPendingRewraps(this.prisma, organizationId, userId, role);
  }

  getRewrapInventory(organizationId: string, reportId: string, userId: string) {
    return getRewrapInventory(this.prisma, organizationId, reportId, userId);
  }

  /** FR-3.8a (3): revokes one of the caller's keys and removes it from every report it could read. */
  revokeUserKey(userId: string, keyId: string, organizationIds: string[]) {
    return revokeUserKeyEverywhere(this.prisma, this.auditService, { userId, keyId, organizationIds });
  }

  /**
   * FR-3.7: Offboards a program defender, increments `recipientSetVersion`, revokes their
   * `ReportRecipient` access across the program's reports, and records an immutable audit event.
   */
  async offboardProgramDefender(
    organizationId: string,
    programId: string,
    defenderId: string,
    actorUserId: string,
    actorRole?: MembershipRole | string,
  ) {
    if (actorRole !== MembershipRole.ORG_OWNER && actorRole !== MembershipRole.ORG_ADMIN) {
      throw new ForbiddenException('Only ORG_OWNER or ORG_ADMIN may offboard a program defender.');
    }

    return this.runWithTenant(organizationId, async (tx) => {
      const defender = await tx.programDefender.findFirst({
        where: { id: defenderId, programId, organizationId, isActive: true },
        select: {
          id: true,
          userId: true,
          programId: true,
        } satisfies Prisma.ProgramDefenderSelect,
      });
      if (!defender) {
        throw new NotFoundException(`Active defender '${defenderId}' not found in program '${programId}'.`);
      }

      await tx.programDefender.update({
        where: { id: defender.id },
        data: { isActive: false },
      });

      const updatedProgram = await tx.program.update({
        where: { id: programId },
        data: { recipientSetVersion: { increment: 1 } },
        select: { id: true, recipientSetVersion: true } satisfies Prisma.ProgramSelect,
      });
      // Counted after the update above, which holds the program row: two removals at once cannot both pass.
      // Without a defender, new reports would be sealed to the offline recovery key alone.
      if ((await tx.programDefender.count({ where: { programId, organizationId, isActive: true } })) === 0) {
        throw new ConflictException('This is the only person who can read the reports of this program. Add somebody else first.');
      }

      const affectedReports = await tx.report.findMany({
        where: { programId, organizationId },
        select: {
          id: true,
          stateVersion: true,
          messages: { select: { id: true } },
          attachments: { select: { id: true } },
          cvssHistory: { select: { id: true } },
          remediations: { select: { id: true } },
        },
      });
      const affectedReportIds = affectedReports.map((r) => r.id);
      const rewrapManifest = affectedReports.map((r) => ({
        reportId: r.id,
        stateVersion: r.stateVersion,
        targetRecipientSetVersion: updatedProgram.recipientSetVersion,
        inventory: {
          messageIds: (r.messages ?? []).map((m) => m.id),
          attachmentIds: (r.attachments ?? []).map((a) => a.id),
          cvssHistoryIds: (r.cvssHistory ?? []).map((c) => c.id),
          remediationIds: (r.remediations ?? []).map((rem) => rem.id),
        },
      }));

      let removedRecipients = 0;
      if (affectedReportIds.length > 0) {
        const deleted = await tx.reportRecipient.deleteMany({
          where: {
            reportId: { in: affectedReportIds },
            userId: defender.userId,
          },
        });
        removedRecipients = deleted.count;
      }

      await this.auditService.appendEvent(
        {
          organizationId,
          organizationSlug: organizationId,
          actorType: ActorType.DEFENDER,
          actorUserId,
          action: 'DEFENDER_OFFBOARDED',
          targetEntityType: 'PROGRAM_DEFENDER',
          targetEntityId: defender.id,
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return {
        success: true,
        programId,
        defenderId: defender.id,
        offboardedUserId: defender.userId,
        recipientSetVersion: updatedProgram.recipientSetVersion,
        removedRecipients,
        affectedReportIds,
        rewrapRequired: affectedReportIds.length > 0,
        rewrapManifest,
      };
    });
  }

  /**
   * FR-3.8: Rotates the program's offline Master Recovery Public Key (ORG_OWNER + Step-Up MFA),
   * strictly validating RFC 9580 v6 packet structure and incrementing `recipientSetVersion`.
   */
  async rotateProgramRecoveryKey(
    organizationId: string,
    programId: string,
    actorUserId: string,
    actorRole: MembershipRole | string | undefined,
    dto: RotateRecoveryKeyDto,
  ) {
    if (actorRole !== MembershipRole.ORG_OWNER) {
      throw new ForbiddenException('Only ORG_OWNER may rotate the program Master Recovery Public Key (FR-3.8).');
    }

    const derivedFingerprint = computeOpenPgpV6FingerprintFromArmor(dto.newRecoveryPublicKeyArmor);
    if (dto.expectedFingerprint && dto.expectedFingerprint.toLowerCase() !== derivedFingerprint) {
      throw new BadRequestException(
        'Supplied expectedFingerprint does not match the RFC 9580 v6 fingerprint derived from the armored key.',
      );
    }

    return this.runWithTenant(organizationId, async (tx) => {
      const program = await tx.program.findFirst({
        where: { id: programId, organizationId },
        select: { id: true, recipientSetVersion: true } satisfies Prisma.ProgramSelect,
      });
      if (!program) {
        throw new NotFoundException(`Program '${programId}' not found in organization.`);
      }

      const updated = await tx.program.update({
        where: { id: program.id },
        data: {
          recoveryPublicKey: dto.newRecoveryPublicKeyArmor.trim(),
          recipientSetVersion: { increment: 1 },
        },
        select: {
          id: true,
          slug: true,
          recipientSetVersion: true,
        } satisfies Prisma.ProgramSelect,
      });

      await this.auditService.appendEvent(
        {
          organizationId,
          organizationSlug: updated.slug || organizationId,
          actorType: ActorType.DEFENDER,
          actorUserId,
          action: 'RECOVERY_KEY_ROTATED',
          targetEntityType: 'PROGRAM',
          targetEntityId: updated.id,
          evidencePayloadSha256: derivedFingerprint,
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return {
        success: true,
        programId: updated.id,
        recoveryKeyFingerprint: derivedFingerprint,
        recipientSetVersion: updated.recipientSetVersion,
      };
    });
  }

  /**
   * FR-3.7 / FR-3.8: Persists client-re-wrapped OpenPGP v6 ciphertexts and updated `ReportRecipient`
   * bindings after defender offboarding or recovery key rotation.
   */
  async rewrapReportKeys(
    organizationId: string,
    reportId: string,
    actorUserId: string,
    actorRole: MembershipRole | string | undefined,
    dto: RewrapReportDto,
  ) {
    if (
      actorRole !== MembershipRole.ORG_OWNER &&
      actorRole !== MembershipRole.ORG_ADMIN &&
      actorRole !== MembershipRole.ORG_DEFENDER
    ) {
      throw new ForbiddenException('Active defender or admin membership is required to re-wrap report keys.');
    }

    if (!dto.encryptedPayload.trim().startsWith('-----BEGIN PGP MESSAGE-----')) {
      throw new BadRequestException('Re-wrapped report payload must be an ASCII-armored OpenPGP message.');
    }
    if (!dto.recipients || dto.recipients.length === 0) {
      throw new BadRequestException('At least one active recipient key binding is required.');
    }

    return this.runWithTenant(organizationId, async (tx) => {
      const report = await tx.report.findFirst({
        where: { id: reportId, organizationId },
        select: {
          id: true,
          programId: true,
          stateVersion: true,
          rejectionReasonCiphertext: true,
          riskRationaleCiphertext: true,
          messages: { select: { id: true } },
          guestPublicKey: true,
          attachments: { select: { id: true, area: true } },
          cvssHistory: { select: { id: true, internalNotesCiphertext: true } },
          remediations: { select: { id: true, configArtifactCiphertext: true, remediationNotesCiphertext: true } },
          retests: { select: { id: true, verificationNotesCiphertext: true } },
          transitionJustifications: { select: { id: true } },
        } satisfies Prisma.ReportSelect,
      });
      if (!report) {
        throw new NotFoundException(`Report '${reportId}' not found.`);
      }

      const program = await tx.program.findFirst({
        where: { id: report.programId, organizationId },
        select: {
          id: true,
          recipientSetVersion: true,
        },
      });
      if (!program) {
        throw new NotFoundException('Parent program not found.');
      }
      if (dto.targetRecipientSetVersion !== program.recipientSetVersion) {
        throw new ConflictException(
          `Stale recipientSetVersion: expected ${program.recipientSetVersion}, received ${dto.targetRecipientSetVersion}.`,
        );
      }

      // The database, not the request, says which keys are the team's: no offboarded defender, revoked key or researcher key.
      const teamKeys = await activeTeamKeys(tx as unknown as Prisma.TransactionClient, organizationId, program.id);
      for (const rec of dto.recipients) {
        if (!rec.userId || teamKeys.get(rec.keyFingerprint.toLowerCase()) !== rec.userId) {
          throw new BadRequestException(`Key '${rec.keyFingerprint}' is not an active key of an active defender of this program.`);
        }
      }

      const requireExactInventory = <T extends { id: string }>(
        label: string,
        expectedIds: string[],
        submitted: T[] | undefined,
      ): T[] => {
        const supplied = submitted ?? [];
        const expected = new Set(expectedIds);
        const received = new Set(supplied.map((row) => row.id));
        if (
          received.size !== supplied.length ||
          received.size !== expected.size ||
          [...expected].some((id) => !received.has(id))
        ) {
          throw new ConflictException(`Incomplete or stale re-wrap inventory for ${label}.`);
        }
        return supplied;
      };
      const rewrappedMessages = requireExactInventory('messages', report.messages.map((row) => row.id), dto.rewrappedMessages);
      const rewrappedAttachments = requireExactInventory('attachments', report.attachments.map((row) => row.id), dto.rewrappedAttachments);
      const rewrappedCvssHistory = requireExactInventory('CVSS history', report.cvssHistory.map((row) => row.id), dto.rewrappedCvssHistory);
      const rewrappedRemediations = requireExactInventory('remediations', report.remediations.map((row) => row.id), dto.rewrappedRemediations);
      const rewrappedRetests = requireExactInventory('retest evidence', report.retests.map((row) => row.id), dto.rewrappedRetestEvidence);
      const rewrappedJustifications = requireExactInventory(
        'transition justifications',
        (report.transitionJustifications ?? []).map((row) => row.id),
        dto.rewrappedJustifications,
      );
      for (const j of rewrappedJustifications) {
        if (!j.justificationCiphertext.trim().startsWith('-----BEGIN PGP MESSAGE-----')) {
          throw new BadRequestException(`Justification ${j.id} must be an OpenPGP message.`);
        }
      }

      // FR-3.8: every ciphertext the report holds is replaced, or the old key set could still read it. A field that
      // exists must come back as OpenPGP armor; a field that is empty must stay empty (nothing new is injected).
      const armored = (value: unknown) => typeof value === 'string' && value.trim().startsWith('-----BEGIN PGP MESSAGE-----');
      const replacement = (label: string, existing: string | null, submitted: string | null | undefined): string | null => {
        if (existing === null) {
          if (submitted !== undefined && submitted !== null) {
            throw new BadRequestException(`${label} is empty on the report and cannot be added by a re-wrap.`);
          }
          return null;
        }
        if (!armored(submitted)) {
          throw new ConflictException(`Incomplete re-wrap: ${label} must be re-encrypted to the current recipients.`);
        }
        return (submitted as string).trim();
      };
      if (!armored(dto.titleCiphertext)) throw new BadRequestException('Re-wrapped title must be an OpenPGP message.');
      for (const msg of rewrappedMessages) {
        if (!armored(msg.encryptedBody)) throw new BadRequestException(`Message ${msg.id} must be an OpenPGP message.`);
      }
      for (const att of rewrappedAttachments) {
        if (!armored(att.originalFilenameCiphertext)) throw new BadRequestException(`Attachment ${att.id} filename must be an OpenPGP message.`);
        // DEC-048: re-sealing must not hand the researcher a file that was kept for the team.
        const { area } = report.attachments.find((row) => row.id === att.id)!;
        if (!isResearcherVisible(area)) assertRecipientsFitArea(area, { keyPacket: att.encryptedFileKeyPacket, name: att.originalFilenameCiphertext }, report.guestPublicKey, teamKeys.keys());
      }
      for (const cvss of rewrappedCvssHistory) {
        if (!armored(cvss.explanationCiphertext)) throw new BadRequestException(`CVSS history ${cvss.id} must be an OpenPGP message.`);
      }
      const cvssNotes = new Map(report.cvssHistory.map((row) => [row.id, row.internalNotesCiphertext]));
      const remediationFields = new Map(report.remediations.map((row) => [row.id, row]));
      const retestNotes = new Map(report.retests.map((row) => [row.id, row.verificationNotesCiphertext]));
      const rejectionReasonCiphertext = replacement('rejection reason', report.rejectionReasonCiphertext, dto.rejectionReasonCiphertext);
      const riskRationaleCiphertext = replacement('risk rationale', report.riskRationaleCiphertext, dto.riskRationaleCiphertext);
      // Resolve every child replacement before the first write, so a refusal leaves nothing half-applied.
      const cvssUpdates = rewrappedCvssHistory.map((cvss) => ({
        id: cvss.id,
        explanationCiphertext: cvss.explanationCiphertext.trim(),
        internalNotesCiphertext: replacement(`CVSS history ${cvss.id} internal notes`, cvssNotes.get(cvss.id) ?? null, cvss.internalNotesCiphertext),
      }));
      const remediationUpdates = rewrappedRemediations.map((rem) => ({
        id: rem.id,
        configArtifactCiphertext: replacement(`Remediation ${rem.id} config artifact`, remediationFields.get(rem.id)?.configArtifactCiphertext ?? null, rem.configArtifactCiphertext),
        remediationNotesCiphertext: replacement(`Remediation ${rem.id} notes`, remediationFields.get(rem.id)?.remediationNotesCiphertext ?? null, rem.remediationNotesCiphertext),
      }));
      const retestUpdates = rewrappedRetests.map((retest) => ({
        id: retest.id,
        verificationNotesCiphertext: replacement(`Retest evidence ${retest.id} notes`, retestNotes.get(retest.id) ?? null, retest.verificationNotesCiphertext),
      }));

      const updatedReport = await tx.report.update({
        where: { id: report.id },
        data: {
          titleCiphertext: dto.titleCiphertext.trim(),
          encryptedPayload: dto.encryptedPayload.trim(),
          payloadBodySha256: dto.payloadBodySha256.toLowerCase(),
          rejectionReasonCiphertext,
          riskRationaleCiphertext,
          // The report's ciphertexts now match the program's current recipient set (FR-3.8b).
          reportRecipientVersion: program.recipientSetVersion,
          stateVersion: { increment: 1 },
        },
        select: { id: true, stateVersion: true } satisfies Prisma.ReportSelect,
      });

      await tx.reportRecipient.deleteMany({ where: { reportId: report.id } });
      await tx.reportRecipient.createMany({
        data: dto.recipients.map((rec) => ({
          reportId: report.id,
          userId: rec.userId ?? null,
          keyFingerprint: rec.keyFingerprint.toLowerCase(),
          recipientLane: rec.recipientLane,
          wrappedSessionKey: rec.wrappedSessionKey,
        })),
      });

      let rewrappedMessageCount = 0;
      for (const msg of rewrappedMessages) {
        const res = await tx.discussionMessage.updateMany({
          where: { id: msg.id, reportId: report.id },
          data: {
            encryptedBody: msg.encryptedBody.trim(),
            bodySha256: msg.bodySha256.toLowerCase(),
            reportRecipientVersion: program.recipientSetVersion,
          },
        });
        if (res.count !== 1) throw new ConflictException(`Message ${msg.id} changed during re-wrap.`);
        rewrappedMessageCount += res.count;
      }

      for (const j of rewrappedJustifications) {
        const res = await tx.reportTransitionJustification.updateMany({
          where: { id: j.id, reportId: report.id },
          data: { justificationCiphertext: j.justificationCiphertext.trim() },
        });
        if (res.count !== 1) throw new ConflictException(`Justification ${j.id} changed during re-wrap.`);
      }

      let rewrappedAttachmentCount = 0;
      for (const att of rewrappedAttachments) {
        const res = await tx.attachment.updateMany({
          where: { id: att.id, reportId: report.id },
          data: {
            originalFilenameCiphertext: att.originalFilenameCiphertext.trim(),
            encryptedFileKeyPacket: att.encryptedFileKeyPacket.trim(),
          },
        });
        if (res.count !== 1) throw new ConflictException(`Attachment ${att.id} changed during re-wrap.`);
        rewrappedAttachmentCount += res.count;
      }

      let rewrappedCvssCount = 0;
      for (const { id, ...data } of cvssUpdates) {
        const cvss = { id };
        const res = await tx.cvssAssessmentHistory.updateMany({ where: { id, reportId: report.id }, data });
        if (res.count !== 1) throw new ConflictException(`CVSS history ${cvss.id} changed during re-wrap.`);
        rewrappedCvssCount += res.count;
      }

      let rewrappedRemediationCount = 0;
      for (const { id, ...data } of remediationUpdates) {
        const rem = { id };
        const res = await tx.remediationRecord.updateMany({ where: { id, reportId: report.id }, data });
        if (res.count !== 1) throw new ConflictException(`Remediation ${rem.id} changed during re-wrap.`);
        rewrappedRemediationCount += res.count;
      }

      let rewrappedRetestCount = 0;
      for (const { id, ...data } of retestUpdates) {
        const retest = { id };
        const res = await tx.retestEvidence.updateMany({ where: { id, reportId: report.id }, data });
        if (res.count !== 1) throw new ConflictException(`Retest evidence ${retest.id} changed during re-wrap.`);
        rewrappedRetestCount += res.count;
      }

      await this.auditService.appendEvent(
        {
          organizationId,
          organizationSlug: organizationId,
          reportId: report.id,
          actorType: ActorType.DEFENDER,
          actorUserId,
          action: 'REPORT_KEY_REWRAPPED',
          targetEntityType: 'REPORT',
          targetEntityId: report.id,
          stateVersion: updatedReport.stateVersion,
          evidencePayloadSha256: dto.payloadBodySha256.toLowerCase(),
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return {
        success: true,
        reportId: report.id,
        recipientSetVersion: program.recipientSetVersion,
        stateVersion: updatedReport.stateVersion,
        recipientCount: dto.recipients.length,
        rewrappedMessageCount,
        versionManifest: {
          reportId: report.id,
          recipientSetVersion: program.recipientSetVersion,
          stateVersion: updatedReport.stateVersion,
          updatedObjects: {
            report: 1,
            messages: rewrappedMessageCount,
            attachments: rewrappedAttachmentCount,
            cvssHistory: rewrappedCvssCount,
            remediations: rewrappedRemediationCount,
            retestEvidence: rewrappedRetestCount,
          },
        },
      };
    });
  }
}
