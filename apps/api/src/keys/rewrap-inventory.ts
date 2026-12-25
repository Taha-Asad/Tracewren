import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { MembershipRole } from '@prisma/client';
import type { PrismaService } from '../database/prisma.service.js';

const ADMIN_ROLES = new Set<string>([MembershipRole.ORG_OWNER, MembershipRole.ORG_ADMIN]);

export interface PendingRewrap {
  reportId: string;
  displayId: string | null;
  programId: string;
  programSlug: string;
  reportRecipientVersion: number;
  targetRecipientSetVersion: number;
  /** Whether the caller holds a key binding on the report and so can re-encrypt it. */
  callerCanRewrap: boolean;
}

/**
 * FR-3.8b: reports whose ciphertexts were written for an older recipient set than their program's current one
 * (after an offboarding, key revocation or recovery-key rotation). Owners and admins see all of them; other
 * defenders see the ones they hold a key binding on.
 */
export async function listPendingRewraps(
  prisma: PrismaService,
  organizationId: string,
  userId: string,
  role: string | undefined,
): Promise<PendingRewrap[]> {
  return prisma.withTenantContext(organizationId, async (tx) => {
    const reports = await tx.report.findMany({
      where: { organizationId },
      select: {
        id: true,
        displayId: true,
        programId: true,
        reportRecipientVersion: true,
        program: { select: { slug: true, recipientSetVersion: true } },
        recipients: { where: { userId }, select: { id: true } },
      },
      orderBy: { createdAt: 'asc' },
      take: 500,
    });
    const isAdmin = role !== undefined && ADMIN_ROLES.has(role);
    return reports
      .filter((r) => r.program && r.reportRecipientVersion < r.program.recipientSetVersion)
      .filter((r) => isAdmin || r.recipients.length > 0)
      .map((r) => ({
        reportId: r.id,
        displayId: r.displayId,
        programId: r.programId,
        programSlug: r.program.slug,
        reportRecipientVersion: r.reportRecipientVersion,
        targetRecipientSetVersion: r.program.recipientSetVersion,
        callerCanRewrap: r.recipients.length > 0,
      }));
  });
}

/**
 * FR-3.8b complete object inventory for one report, for a defender who holds a key binding on it: every
 * ciphertext to re-encrypt, the lane each belongs to, and the current recipient keys to encrypt for.
 * Only public keys and ciphertexts are returned; decryption happens in the defender's browser.
 */
export async function getRewrapInventory(prisma: PrismaService, organizationId: string, reportId: string, userId: string) {
  return prisma.withTenantContext(organizationId, async (tx) => {
    const report = await tx.report.findFirst({
      where: { id: reportId, organizationId },
      select: {
        id: true,
        displayId: true,
        programId: true,
        reportRecipientVersion: true,
        titleCiphertext: true,
        encryptedPayload: true,
        rejectionReasonCiphertext: true,
        riskRationaleCiphertext: true,
        guestPublicKey: true,
        hunterId: true,
        recipients: { where: { userId }, select: { id: true } },
        messages: { select: { id: true, lane: true, encryptedBody: true }, orderBy: { createdAt: 'asc' } },
        attachments: { select: { id: true, area: true, originalFilenameCiphertext: true, encryptedFileKeyPacket: true } },
        cvssHistory: { select: { id: true, explanationCiphertext: true, internalNotesCiphertext: true } },
        remediations: { select: { id: true, configArtifactCiphertext: true, remediationNotesCiphertext: true } },
        retests: { select: { id: true, verificationNotesCiphertext: true } },
        transitionJustifications: { select: { id: true, justificationCiphertext: true } },
      },
    });
    if (!report) throw new NotFoundException(`Report '${reportId}' not found.`);
    if (report.recipients.length === 0) {
      throw new ForbiddenException('You hold no key on this report. A defender who does must re-encrypt it.');
    }
    const program = await tx.program.findFirst({
      where: { id: report.programId, organizationId },
      select: {
        slug: true,
        recipientSetVersion: true,
        recoveryPublicKey: true,
        defenders: {
          where: { isActive: true },
          select: { userId: true, user: { select: { keys: { where: { isActive: true }, select: { fingerprint: true, publicKeyArmor: true } } } } },
        },
      },
    });
    if (!program) throw new NotFoundException('Parent program not found.');

    const defenderKeys = program.defenders.flatMap((d) =>
      (d.user?.keys ?? []).map((k) => ({ userId: d.userId, fingerprint: k.fingerprint.toLowerCase(), publicKeyArmor: k.publicKeyArmor })),
    );
    const { recipients: _callerBinding, transitionJustifications, ...ciphertexts } = report;
    return {
      ...ciphertexts,
      justifications: transitionJustifications,
      programSlug: program.slug,
      targetRecipientSetVersion: program.recipientSetVersion,
      recoveryPublicKey: program.recoveryPublicKey,
      defenderKeys,
      /** Registered researchers have no key on file yet; their Class B copy cannot be re-encrypted for them. */
      researcherKeyAvailable: Boolean(report.guestPublicKey),
    };
  });
}
