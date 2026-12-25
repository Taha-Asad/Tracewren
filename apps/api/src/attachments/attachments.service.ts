import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ActorType, MembershipRole, Prisma, UploadReservationStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { parseOpenPgpV6KeyPacket } from '../crypto/openpgp-envelope.helper.js';
import { notifyUsers, programTeam } from '../notifications/inbox.js';
import type { ResearcherActor } from '../reports/researcher-actions.js';
import { QuotaExceededException } from '../database/quota-errors.js';
import { presignR2GetUrl, presignR2PutUrl, verifyR2ObjectUploaded } from './r2-sigv4.util.js';
import {
  CommitAttachmentDto,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_REPORT,
  TeamReserveAttachmentDto,
} from './dto/attachment.dto.js';
import { activeTeamKeys, assertRecipientsFitArea, isResearcherVisible, sameLimit, type FileArea } from './file-areas.js';

/**
 * FR-1.2b / FR-3.5b: only someone who can read a report may add to it. Attachments are Class B ciphertext
 * encrypted for the report's recipients, so the writer must be the submitting researcher or hold a
 * REPORT_RECIPIENT binding on that report (rows exist only while active; offboarding deletes them).
 * Organization role alone is not enough, owners and admins included (audit #118 F1).
 */
async function assertCanWriteReportAttachments(
  tx: PrismaService,
  organizationId: string,
  reportId: string,
  actorUserId: string | null,
  researcher?: ResearcherActor,
): Promise<WritableReport> {
  const report = await tx.report.findFirst({
    where: { id: reportId, organizationId },
    select: {
      id: true,
      hunterId: true,
      guestActorId: true,
      guestPublicKey: true,
      programId: true,
      displayId: true,
      operationalLabel: true,
      assignedDefenderId: true,
      state: true,
      organization: { select: { slug: true } },
      recipients: { select: { userId: true } },
    },
  });
  if (!report) {
    throw new NotFoundException(`Report '${reportId}' not found.`);
  }
  if (researcher) {
    if (!isOwnReport(report, researcher)) throw new NotFoundException(`Report '${reportId}' not found.`);
    if (report.state === 'WITHDRAWN') throw new ConflictException('This report was withdrawn, so files cannot be added.');
    return { ...report, onTeam: false };
  }
  const onTeam = report.recipients.some((r) => r.userId === actorUserId);
  if (report.hunterId !== actorUserId && !onTeam) {
    throw new ForbiddenException('Only the submitting researcher or a recipient of this report can add attachments.');
  }
  return { ...report, onTeam };
}

interface WritableReport {
  /** Holds a key on the report, as opposed to having sent it. */
  onTeam: boolean;
  recipients: Array<{ userId: string | null }>;
  hunterId: string | null;
  guestPublicKey: string | null;
  programId: string;
  displayId: string | null;
  operationalLabel: string | null;
  assignedDefenderId: string | null;
  organization?: { slug: string };
}

function isOwnReport(report: { hunterId: string | null; guestActorId?: string | null }, researcher: ResearcherActor): boolean {
  return researcher.type === ActorType.HUNTER
    ? report.hunterId === researcher.userId
    : Boolean(report.guestActorId) && report.guestActorId === researcher.guestActorId;
}

/** SRS Section 2.6: cluster-wide R2 allocation ceiling (9.5 GiB). The per-tenant 1 GiB cap is organizations.storage_quota_bytes. */
export const CLUSTER_R2_CEILING_BYTES = 10_200_547_328n;
/** Several attempts can each need their own proof, so this is not the limit of one fix (MAX_FIX_PROOFS). */
const MAX_FIX_PROOFS_PER_REPORT = 30;

@Injectable()
export class AttachmentsService {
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

  /**
   * FR-3.5b Phase 1: Reserves an encrypted R2 upload slot with exact byte-size binding and
   * returns a short-lived SigV4 presigned PUT URL (15 minutes).
   */
  async reserveUpload(
    organizationId: string,
    reportId: string,
    actorUserId: string | null,
    actorRole: MembershipRole | string | undefined,
    dto: TeamReserveAttachmentDto,
    researcher?: ResearcherActor,
  ) {
    if (actorRole === MembershipRole.ORG_READONLY) {
      throw new ForbiddenException('ORG_READONLY members cannot upload report attachments.');
    }
    if (dto.exactCiphertextBytes < 1 || dto.exactCiphertextBytes > MAX_ATTACHMENT_BYTES) {
      throw new BadRequestException(`Attachment size must be between 1 byte and ${MAX_ATTACHMENT_BYTES} bytes (25 MiB).`);
    }

    const r2ObjectKey = `tenants/${organizationId}/reports/${reportId}/${randomUUID()}.bin.pgp`;
    const uploadUrl = presignR2PutUrl({
      objectKey: r2ObjectKey,
      exactContentLength: dto.exactCiphertextBytes,
      expiresSeconds: 900,
    });
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    return this.runWithTenant(organizationId, async (tx) => {
      // Authorize before any quota is charged.
      const { onTeam } = await assertCanWriteReportAttachments(tx, organizationId, reportId, actorUserId, researcher);
      const area: FileArea = onTeam ? (dto.area ?? 'TEAM_SHARED') : 'RESEARCHER';

      // Counted for each side on its own, so the researcher learns nothing about files kept from them (DEC-048).
      const existingCount = await tx.attachment.count({ where: { reportId, ...sameLimit(area) } });
      const most = area === 'FIX_PROOF' ? MAX_FIX_PROOFS_PER_REPORT : MAX_ATTACHMENTS_PER_REPORT;
      if (existingCount >= most) {
        throw new BadRequestException(`This report already holds ${most} files of this kind, which is the most it can.`);
      }

      // FR-8.4: charge the exact ciphertext size to the cluster, then the tenant (lock order 1 -> 2).
      // The cron finalizer credits both back when an expired reservation is physically deleted.
      const bytes = BigInt(dto.exactCiphertextBytes);
      const clusterCharged = await tx.$executeRaw`
        UPDATE bbt_core.cluster_storage_state
           SET total_r2_allocated_bytes = total_r2_allocated_bytes + ${bytes}, updated_at = now()
         WHERE singleton_id = 1 AND total_r2_allocated_bytes + ${bytes} <= ${CLUSTER_R2_CEILING_BYTES}`;
      if (clusterCharged !== 1) {
        throw new QuotaExceededException('CLUSTER_R2_CAPACITY_EXCEEDED', 'Attachment storage for the service is full.');
      }
      const tenantCharged = await tx.$executeRaw`
        UPDATE bbt_core.organizations
           SET r2_used_bytes = r2_used_bytes + ${bytes}
         WHERE id = ${organizationId}::uuid AND r2_used_bytes + ${bytes} <= storage_quota_bytes`;
      if (tenantCharged !== 1) {
        throw new QuotaExceededException('TENANT_R2_QUOTA_EXCEEDED', 'This organization has used its 1 GiB of attachment storage.');
      }

      const reservation = await tx.uploadReservation.create({
        data: {
          organizationId,
          reportId,
          submissionSessionId: dto.submissionSessionId ?? null,
          r2ObjectKey,
          exactCiphertextBytes: BigInt(dto.exactCiphertextBytes),
          ciphertextSha256: dto.ciphertextSha256.toLowerCase(),
          area,
          status: UploadReservationStatus.RESERVED,
          expiresAt,
        },
        select: {
          id: true,
          r2ObjectKey: true,
          expiresAt: true,
        } satisfies Prisma.UploadReservationSelect,
      });

      return {
        reservationId: reservation.id,
        r2ObjectKey: reservation.r2ObjectKey,
        uploadUrl,
        expiresAt: reservation.expiresAt.toISOString(),
        requiredHeaders: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(dto.exactCiphertextBytes),
        'If-None-Match': '*',
        },
      };
    });
  }

  /**
   * FR-3.5b Phase 2: Atomically binds a completed R2 upload reservation (`RESERVED` -> `BOUND`),
   * creates the `Attachment` metadata row, and logs an immutable `ATTACHMENT_COMMITTED` audit event.
   */
  async commitAttachment(
    organizationId: string,
    reportId: string,
    actorUserId: string | null,
    actorRole: MembershipRole | string | undefined,
    dto: CommitAttachmentDto,
    researcher?: ResearcherActor,
  ) {
    if (actorRole === MembershipRole.ORG_READONLY) {
      throw new ForbiddenException('ORG_READONLY members cannot commit report attachments.');
    }
    parseOpenPgpV6KeyPacket(dto.encryptedFileKeyPacket.trim());

    return this.runWithTenant(organizationId, async (tx) => {
      // A reservation alone is not authority: the committer must still be able to read the report.
      const report = await assertCanWriteReportAttachments(tx, organizationId, reportId, actorUserId, researcher);
      const now = new Date();
      const reservation = await tx.uploadReservation.findFirst({
        where: {
          id: dto.reservationId,
          organizationId,
          reportId,
        },
        select: {
          id: true,
          r2ObjectKey: true,
          exactCiphertextBytes: true,
          ciphertextSha256: true,
          area: true,
          status: true,
          expiresAt: true,
        } satisfies Prisma.UploadReservationSelect,
      });
      if (!reservation) {
        throw new NotFoundException(`Upload reservation '${dto.reservationId}' not found for report.`);
      }
      if (reservation.status !== UploadReservationStatus.RESERVED) {
        throw new ConflictException(`Upload reservation is already in state '${reservation.status}'.`);
      }
      if (reservation.expiresAt.getTime() <= now.getTime()) {
        throw new ConflictException('Upload reservation has expired.');
      }
      // The area was fixed when the slot was reserved. A slot reserved before DEC-048 has none.
      const area = reservation.area ?? (report.onTeam ? 'TEAM_SHARED' : 'RESEARCHER');
      if ((area === 'RESEARCHER') === report.onTeam) throw new ForbiddenException('This upload was reserved by the other side of the report.');
      const teamKeys = isResearcherVisible(area) ? [] : (await activeTeamKeys(tx as unknown as Prisma.TransactionClient, organizationId, report.programId)).keys();
      assertRecipientsFitArea(area, { keyPacket: dto.encryptedFileKeyPacket, name: dto.originalFilenameCiphertext }, report.guestPublicKey, teamKeys);

      // FR-3.5b: Confirm the encrypted blob actually exists in R2 with exact reserved byte size
      await verifyR2ObjectUploaded({
        objectKey: reservation.r2ObjectKey,
        expectedBytes: Number(reservation.exactCiphertextBytes),
      });

      const bound = await tx.uploadReservation.updateMany({
        where: {
          id: reservation.id,
          status: UploadReservationStatus.RESERVED,
        },
        data: { status: UploadReservationStatus.BOUND },
      });
      if (bound.count !== 1) {
        throw new ConflictException('Upload reservation was concurrently consumed.');
      }

      const attachment = await tx.attachment.create({
        data: {
          reportId,
          reservationId: reservation.id,
          r2ObjectKey: reservation.r2ObjectKey,
          originalFilenameCiphertext: dto.originalFilenameCiphertext.trim(),
          mimeType: 'application/octet-stream',
          fileBytes: reservation.exactCiphertextBytes,
          ciphertextSha256: reservation.ciphertextSha256,
          encryptedFileKeyPacket: dto.encryptedFileKeyPacket.trim(),
          area,
        },
        select: {
          id: true,
          reportId: true,
          r2ObjectKey: true,
          fileBytes: true,
          ciphertextSha256: true,
          createdAt: true,
        } satisfies Prisma.AttachmentSelect,
      });

      await this.auditService.appendEvent(
        {
          organizationId,
          organizationSlug: report.organization?.slug ?? organizationId,
          reportId,
          actorType: researcher?.type ?? ActorType.DEFENDER,
          actorUserId: researcher?.type === ActorType.HUNTER ? researcher.userId : actorUserId,
          actorGuestActorId: researcher?.type === ActorType.GUEST ? researcher.guestActorId : null,
          action: 'ATTACHMENT_COMMITTED',
          targetEntityType: 'ATTACHMENT',
          targetEntityId: attachment.id,
          evidencePayloadSha256: attachment.ciphertextSha256,
          // Whoever sent the report is not even told that something changed.
          quietForUserId: isResearcherVisible(area) || report.recipients.some((r) => r.userId === report.hunterId) ? null : report.hunterId,
        },
        tx as unknown as Prisma.TransactionClient,
      );

      const event = { organizationId, reportId, eventType: 'FILE_ADDED', displayId: report.displayId, operationalLabel: report.operationalLabel };
      const people = report.onTeam
        ? isResearcherVisible(area) ? [report.hunterId] : []
        : report.assignedDefenderId
          ? [report.assignedDefenderId]
          : await programTeam(tx, organizationId, report.programId);
      await notifyUsers(tx, event, people, actorUserId);

      return {
        success: true,
        attachment: {
          id: attachment.id,
          reportId: attachment.reportId,
          r2ObjectKey: attachment.r2ObjectKey,
          fileBytes: Number(attachment.fileBytes),
          ciphertextSha256: attachment.ciphertextSha256,
          area,
          createdAt: attachment.createdAt.toISOString(),
        },
      };
    });
  }

  /**
   * FR-3.5c: Lists encrypted attachments for a report and issues short-lived (300s) presigned
   * R2 GET URLs only to authorized Class B recipients (never to ORG_READONLY).
   */
  async listAttachments(
    organizationId: string,
    reportId: string,
    actorUserId: string | null,
    actorRole: MembershipRole | string | undefined,
    researcher?: ResearcherActor,
  ) {
    return this.runWithTenant(organizationId, async (tx) => {
      const report = await tx.report.findFirst({
        where: { id: reportId, organizationId },
        include: {
          recipients: { select: { userId: true } },
          attachments: { orderBy: { createdAt: 'asc' } },
        },
      });
      if (!report || (researcher && !isOwnReport(report, researcher))) {
        throw new NotFoundException(`Report '${reportId}' not found.`);
      }

      // FR-1.2b: download URLs and wrapped file keys go only to the submitter or a bound recipient, the same
      // rule as adding attachments. Organization role grants nothing here; an owner or admin without a
      // binding uses the audited recovery path. ORG_READONLY keeps metadata-only visibility.
      const onTeam = !researcher && (report.recipients ?? []).some((r) => r.userId === actorUserId);
      const isReadOnly = actorRole === MembershipRole.ORG_READONLY;
      const isAuthorized =
        Boolean(researcher) ||
        (!isReadOnly && (report.hunterId === actorUserId || onTeam));

      if (!isAuthorized && !isReadOnly) {
        throw new ForbiddenException('Caller is not an authorized recipient for this report.');
      }

      // DEC-048: whoever sent the report, by any route, is never told that team files exist.
      const listed = onTeam || (isReadOnly && report.hunterId !== actorUserId) ? report.attachments : report.attachments.filter((att) => isResearcherVisible(att.area));
      return listed.map((att) => ({
        id: att.id,
        reportId: att.reportId,
        fileBytes: Number(att.fileBytes),
        ciphertextSha256: att.ciphertextSha256,
        area: att.area,
        ...(onTeam ? { remediationRecordId: att.remediationRecordId } : {}),
        originalFilenameCiphertext: isAuthorized ? att.originalFilenameCiphertext : null,
        encryptedFileKeyPacket: isAuthorized ? att.encryptedFileKeyPacket : null,
        downloadUrl: isAuthorized
          ? presignR2GetUrl({ objectKey: att.r2ObjectKey, expiresSeconds: 300 })
          : null,
        createdAt: att.createdAt.toISOString(),
      }));
    });
  }
}
