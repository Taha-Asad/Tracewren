import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { extractOpenPgpV6KeyFingerprintsFromArmor, parseOpenPgpV6KeyPacket } from '../crypto/openpgp-envelope.helper.js';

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

/**
 * Checks the recipients of a wrapped file key against its area. A shared file must open for the researcher (FR-1.2b); a
 * team file must not be sealed to them at all, unless that key also belongs to a recipient of the report on the team.
 */
export function assertRecipientsFitArea(area: string | null | undefined, keyPacket: string, researcherKey: string | null, teamFingerprints: string[]): void {
  const { recipientFingerprints } = parseOpenPgpV6KeyPacket(keyPacket.trim());
  if (!researcherKey) return;
  const own = extractOpenPgpV6KeyFingerprintsFromArmor(researcherKey).allFingerprints;
  const sealedToThem = own.some((fp) => recipientFingerprints.includes(fp));
  if (isResearcherVisible(area)) {
    if (!sealedToThem) throw new BadRequestException('The file must also be encrypted for the researcher who sent this report.');
  } else if (sealedToThem && !teamFingerprints.some((fp) => own.includes(fp.toLowerCase()))) {
    throw new BadRequestException('A file for the team must not be encrypted for the researcher.');
  }
}
