import { NotFoundException } from '@nestjs/common';
import { ActorType, Prisma } from '@prisma/client';
import type { PrismaService } from '../database/prisma.service.js';
import type { AuditService } from '../audit/audit.service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface KeyRevocationOrgResult {
  organizationId: string;
  programs: Array<{ programId: string; recipientSetVersion: number }>;
  affectedReportIds: string[];
  removedRecipients: number;
}

export interface KeyRevocationResult {
  success: true;
  keyId: string;
  alreadyRevoked: boolean;
  organizations: KeyRevocationOrgResult[];
  rewrapRequired: boolean;
}

/**
 * FR-3.8a (3) global key revocation. For every organization the user belongs to (ascending id), inside
 * that tenant's RLS context: lock the programs they defend in ascending id order, bump each program's
 * recipientSetVersion, drop the REPORT_RECIPIENT bindings for this key on those programs' reports, and
 * audit it. The key is marked revoked last, so a run interrupted part-way can simply be repeated.
 *
 * Deviation, recorded in DEC-031: PROGRAM_DEFENDER rows stay active. Here they bind a user, not a key,
 * so the defender keeps their role and is re-added to reports once they register a new key and the
 * reports are re-wrapped.
 */
export async function revokeUserKeyEverywhere(
  prisma: PrismaService,
  audit: AuditService,
  params: { userId: string; keyId: string; organizationIds: string[] },
): Promise<KeyRevocationResult> {
  const key = await prisma.userKey.findFirst({
    where: { id: params.keyId, userId: params.userId },
    select: { id: true, isActive: true, fingerprint: true },
  });
  if (!key) throw new NotFoundException(`User key '${params.keyId}' not found.`);
  if (!key.isActive) {
    return { success: true, keyId: key.id, alreadyRevoked: true, organizations: [], rewrapRequired: false };
  }

  const orgIds = [...new Set(params.organizationIds.filter((id) => UUID_RE.test(id)))].sort();
  const organizations: KeyRevocationOrgResult[] = [];
  for (const organizationId of orgIds) {
    const result = await prisma.withTenantContext(organizationId, async (tx) => {
      const defenderRows = await tx.programDefender.findMany({
        where: { organizationId, userId: params.userId, isActive: true },
        select: { programId: true },
      });
      const programIds = [...new Set(defenderRows.map((d) => d.programId))].sort();
      if (programIds.length === 0) return null;

      await tx.$queryRaw`
        SELECT id FROM bbt_core.programs
        WHERE organization_id = ${organizationId}::uuid AND id = ANY(${programIds}::uuid[])
        ORDER BY id ASC
        FOR UPDATE`;
      const programs: KeyRevocationOrgResult['programs'] = [];
      for (const programId of programIds) {
        const updated = await tx.program.update({
          where: { id: programId },
          data: { recipientSetVersion: { increment: 1 } },
          select: { id: true, recipientSetVersion: true },
        });
        programs.push({ programId: updated.id, recipientSetVersion: updated.recipientSetVersion });
      }

      const bindings = await tx.reportRecipient.findMany({
        where: { userId: params.userId, keyFingerprint: key.fingerprint, report: { organizationId, programId: { in: programIds } } },
        select: { reportId: true },
      });
      const affectedReportIds = [...new Set(bindings.map((b) => b.reportId))].sort();
      const deleted = affectedReportIds.length
        ? await tx.reportRecipient.deleteMany({
            where: { userId: params.userId, keyFingerprint: key.fingerprint, reportId: { in: affectedReportIds } },
          })
        : { count: 0 };

      const org = await tx.organization.findUnique({ where: { id: organizationId }, select: { slug: true } });
      await audit.appendEvent(
        {
          organizationId,
          organizationSlug: org?.slug ?? organizationId,
          actorType: ActorType.DEFENDER,
          actorUserId: params.userId,
          action: 'USER_KEY_REVOKED',
          targetEntityType: 'USER_KEY',
          targetEntityId: key.id,
        },
        tx as unknown as Prisma.TransactionClient,
      );
      return { organizationId, programs, affectedReportIds, removedRecipients: deleted.count };
    });
    if (result) organizations.push(result);
  }

  await prisma.userKey.update({ where: { id: key.id }, data: { isActive: false, revokedAt: new Date() } });
  return {
    success: true,
    keyId: key.id,
    alreadyRevoked: false,
    organizations,
    rewrapRequired: organizations.some((o) => o.affectedReportIds.length > 0),
  };
}
