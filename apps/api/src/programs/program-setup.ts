import type { Prisma } from '@prisma/client';
import { cleanScopeList } from '../program-scope.js';

export interface ProgramSetupInput {
  programName?: string;
  contactEmail?: string;
  inScope?: string[];
  outOfScope?: string[];
}

/** Writes what onboarding asked about the organization's first program (G-15). Runs in the tenant transaction. */
export async function applyProgramSetup(tx: Prisma.TransactionClient, organizationId: string, dto: ProgramSetupInput): Promise<void> {
  const data: Prisma.ProgramUpdateInput = {
    ...(dto.programName ? { name: dto.programName.trim() } : {}),
    ...(dto.contactEmail ? { contactEmail: dto.contactEmail.toLowerCase().trim() } : {}),
    ...(dto.inScope ? { inScopeAssets: cleanScopeList(dto.inScope) } : {}),
    ...(dto.outOfScope ? { outOfScopeAssets: cleanScopeList(dto.outOfScope) } : {}),
  };
  if (Object.keys(data).length === 0) return;
  const first = await tx.program.findFirst({ where: { organizationId }, orderBy: { createdAt: 'asc' }, select: { id: true } });
  if (first) await tx.program.update({ where: { id: first.id }, data });
}
