import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { extractOpenPgpV6KeyFingerprintsFromArmor, parseOpenPgpV6EncryptedMessage, parseOpenPgpV6KeyPacket } from '../crypto/openpgp-envelope.helper.js';

/** DEC-048: who a file on a report is from and for. Null in the database means older than this, and shared with the researcher. */
export const TEAM_FILE_AREAS = ['TEAM_SHARED', 'TEAM_ONLY', 'FIX_PROOF'] as const;
export type TeamFileArea = (typeof TEAM_FILE_AREAS)[number];
export type FileArea = 'RESEARCHER' | TeamFileArea;

/** The most proof files one configuration fix can carry. */
export const MAX_FIX_PROOFS = 5;

/** An allow-list: an area added later stays hidden from the researcher until it is named here. */
export const isResearcherVisible = (area: string | null | undefined): boolean => area == null || area === 'RESEARCHER' || area === 'TEAM_SHARED';

/** Files that count against the same limit, so files the researcher cannot see never use up theirs. */
export function sameLimit(area: FileArea): Prisma.AttachmentWhereInput {
  if (area === 'RESEARCHER') return { OR: [{ area: null }, { area: 'RESEARCHER' }] };
  return { area: area === 'FIX_PROOF' ? area : { in: ['TEAM_SHARED', 'TEAM_ONLY'] } };
}

/** The keys that belong to the team now, read from the database: active keys of the program's active defenders, by fingerprint. */
export async function activeTeamKeys(tx: Prisma.TransactionClient, organizationId: string, programId: string): Promise<Map<string, string>> {
  const defenders = await tx.programDefender.findMany({
    where: { organizationId, programId, isActive: true },
    select: { userId: true, user: { select: { keys: { where: { isActive: true }, select: { fingerprint: true } } } } },
  });
  return new Map(defenders.flatMap((d) => (d.user?.keys ?? []).map((k): [string, string] => [k.fingerprint.toLowerCase(), d.userId])));
}

/**
 * Checks who a file's wrapped key and its sealed name are for. A shared file must open for the researcher (FR-1.2b); a team
 * file must not be sealed to them at all, unless that key also belongs to the team. `teamFingerprints` must come from
 * `activeTeamKeys`, never from the request.
 */
export function assertRecipientsFitArea(
  area: string | null | undefined,
  sealed: { keyPacket: string; name: string },
  researcherKey: string | null,
  teamFingerprints: Iterable<string>,
): void {
  const forKey = parseOpenPgpV6KeyPacket(sealed.keyPacket.trim()).recipientFingerprints;
  if (!researcherKey) return;
  const name = parseOpenPgpV6EncryptedMessage(sealed.name.trim());
  if (name.anonymousRecipients > 0) throw new BadRequestException('The file name must say which keys it is encrypted for.');
  const own = extractOpenPgpV6KeyFingerprintsFromArmor(researcherKey).allFingerprints;
  const reaches = (recipients: string[]) => own.some((fp) => recipients.includes(fp));
  if (isResearcherVisible(area)) {
    if (!reaches(forKey) || !reaches(name.recipientFingerprints)) throw new BadRequestException('The file and its name must also be encrypted for the researcher who sent this report.');
  } else if ((reaches(forKey) || reaches(name.recipientFingerprints)) && ![...teamFingerprints].some((fp) => own.includes(fp.toLowerCase()))) {
    throw new BadRequestException('A file for the team must not be encrypted for the researcher.');
  }
}
