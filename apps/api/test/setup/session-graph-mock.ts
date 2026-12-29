import { vi } from 'vitest';

/**
 * Adds withUserContext/withTenantContext to a mocked PrismaService so SessionAuthGuard's
 * RLS-safe two-phase load (loadUserTenantGraph) resolves from the nested `session.user`
 * fixture returned by the last `session.findUnique` call. Unit-test helper only.
 */
export function addSessionGraphContexts(prisma: any): any {
  const lastSessionUser = async () => (await prisma.session.findUnique.mock.results.at(-1)?.value)?.user;
  prisma.withUserContext = vi.fn(async (_userId: string, fn: any) => {
    const u = await lastSessionUser();
    return fn({
      user: { findUnique: vi.fn().mockResolvedValue(u ?? null) },
      userMembership: {
        findMany: vi.fn(async (args: any) =>
          (u?.memberships ?? [])
            .filter((m: any) => !args?.where?.status || !m.status || m.status === args.where.status)
            .map(({ organization: _o, ...m }: any) => m),
        ),
      },
    });
  });
  prisma.withTenantContext = vi.fn(async (orgId: string, fn: any) => {
    const u = await lastSessionUser();
    const m = (u?.memberships ?? []).find((x: any) => x.organizationId === orgId);
    return fn({
      organization: { findUnique: vi.fn().mockResolvedValue(m?.organization ?? { id: orgId, slug: orgId }) },
      programDefender: {
        findMany: vi.fn(async () => (u?.assignedPrograms ?? []).filter((p: any) => p.isActive !== false)),
      },
    });
  });
  return prisma;
}
