import type { Organization, Program, ProgramDefender, User, UserMembership } from '@prisma/client';
import type { PrismaService } from '../database/prisma.service.js';

export type MembershipWithOrganization = UserMembership & { organization: Organization };
export type DefenderWithProgram = ProgramDefender & { program: Program };

export interface UserTenantGraph {
  user: User;
  memberships: MembershipWithOrganization[];
  assignedPrograms: DefenderWithProgram[];
}

/**
 * Loads a user, their ACTIVE memberships and active program assignments without ever reading a
 * FORCE RLS table outside its context:
 *   1. users (no RLS) + user_memberships inside withUserContext (own-row policy);
 *   2. organizations, program_defenders and programs inside withTenantContext, one org at a time.
 * Memberships whose organization is not visible in its own tenant context are dropped (fail closed).
 * Returns null when the user does not exist.
 */
export async function loadUserTenantGraph(
  prisma: PrismaService,
  userId: string,
  options: { includeInactiveMemberships?: boolean } = {},
): Promise<UserTenantGraph | null> {
  const base = await prisma.withUserContext(userId, async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) return null;
    const rows = await tx.userMembership.findMany({
      where: options.includeInactiveMemberships ? { userId } : { userId, status: 'ACTIVE' },
      orderBy: { createdAt: 'asc' },
    });
    return { user, rows };
  });
  if (!base) return null;

  const memberships: MembershipWithOrganization[] = [];
  const assignedPrograms: DefenderWithProgram[] = [];
  for (const row of base.rows) {
    const scoped = await prisma.withTenantContext(row.organizationId, async (tx) => {
      const organization = await tx.organization.findUnique({ where: { id: row.organizationId } });
      const defenders = organization
        ? await tx.programDefender.findMany({
            where: { organizationId: row.organizationId, userId, isActive: true },
            include: { program: true },
          })
        : [];
      return { organization, defenders };
    });
    if (!scoped.organization) continue;
    memberships.push({ ...row, organization: scoped.organization });
    assignedPrograms.push(...scoped.defenders);
  }
  return { user: base.user, memberships, assignedPrograms };
}
