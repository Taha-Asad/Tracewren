import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

/**
 * Which program a submission may target (FR-1.5b): any public one, or a private one that admitted this
 * signed-in researcher. Everybody else gets the same "unavailable" answer as for a program that does not exist.
 */
export function programWhereFor(programId: string, organizationId: string, hunterId: string | null): Prisma.ProgramWhereInput {
  if (!hunterId) return { id: programId, organizationId, visibility: 'PUBLIC' };
  return {
    id: programId,
    organizationId,
    OR: [{ visibility: 'PUBLIC' }, { visibility: 'INVITE_ONLY', researchers: { some: { userId: hunterId } } }],
  };
}

export function assertProgramAccepts(program: { submissionsPausedAt?: Date | null }): void {
  if (program.submissionsPausedAt) {
    throw new ConflictException('SUBMISSIONS_PAUSED: This program is not taking new reports right now.');
  }
}
