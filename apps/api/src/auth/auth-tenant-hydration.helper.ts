import type { MembershipRole, ProgramDefenderRole } from '@prisma/client';
import type { PrismaService } from '../database/prisma.service.js';

export interface HydratedMembershipSummary {
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  role: MembershipRole;
  domain: string | null;
  domainVerified: boolean;
  onboardingCompletedAt: string | null;
}

export interface HydratedProgramAssignmentSummary {
  programId: string;
  programSlug: string;
  role: ProgramDefenderRole;
}

/**
 * Hydrates a user's active organization memberships and program defender assignments
 * strictly inside transaction-local RLS tenant context (`withTenantContext`) so
 * `FORCE ROW LEVEL SECURITY` on `organizations`, `programs`, and `program_defenders`
 * is never violated during login under `bbt_app_runtime`.
 */
export async function hydrateUserTenantsForAuth(
  prisma: PrismaService,
  user: {
    id: string;
    memberships?: Array<{
      organizationId: string;
      role: MembershipRole;
      organization?: {
        name: string;
        slug: string;
        domain: string | null;
        domainVerified: boolean;
        onboardingCompletedAt: Date | null;
      };
    }>;
    assignedPrograms?: Array<{
      programId: string;
      role: ProgramDefenderRole;
      program?: { slug: string };
    }>;
  },
): Promise<{
  memberships: HydratedMembershipSummary[];
  assignedPrograms: HydratedProgramAssignmentSummary[];
}> {
  const rawMemberships = user.memberships ?? [];
  const memberships: HydratedMembershipSummary[] = [];
  const assignedPrograms: HydratedProgramAssignmentSummary[] = [];

  for (const m of rawMemberships) {
    if (m.organization) {
      memberships.push({
        organizationId: m.organizationId,
        organizationName: m.organization.name,
        organizationSlug: m.organization.slug,
        role: m.role,
        domain: m.organization.domain,
        domainVerified: m.organization.domainVerified,
        onboardingCompletedAt: m.organization.onboardingCompletedAt?.toISOString() || null,
      });
      continue;
    }
    if (typeof prisma.withTenantContext !== 'function') continue;

    const hydrated = await prisma.withTenantContext(m.organizationId, async (tx) => {
      const org = await tx.organization.findUnique({
        where: { id: m.organizationId },
        select: { name: true, slug: true, domain: true, domainVerified: true, onboardingCompletedAt: true },
      });
      const defs =
        typeof tx.programDefender?.findMany === 'function'
          ? await tx.programDefender.findMany({
              where: { organizationId: m.organizationId, userId: user.id, isActive: true },
              include: { program: { select: { slug: true } } },
            })
          : [];
      return { org, defs };
    });

    if (hydrated.org) {
      memberships.push({
        organizationId: m.organizationId,
        organizationName: hydrated.org.name,
        organizationSlug: hydrated.org.slug,
        role: m.role,
        domain: hydrated.org.domain,
        domainVerified: hydrated.org.domainVerified,
        onboardingCompletedAt: hydrated.org.onboardingCompletedAt?.toISOString() || null,
      });
    }
    for (const d of hydrated.defs) {
      if (d.program?.slug) {
        assignedPrograms.push({
          programId: d.programId,
          programSlug: d.program.slug,
          role: d.role,
        });
      }
    }
  }

  if (assignedPrograms.length === 0 && Array.isArray(user.assignedPrograms)) {
    for (const p of user.assignedPrograms) {
      if (p.program?.slug) {
        assignedPrograms.push({ programId: p.programId, programSlug: p.program.slug, role: p.role });
      }
    }
  }

  return { memberships, assignedPrograms };
}
