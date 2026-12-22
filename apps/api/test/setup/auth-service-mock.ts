import { vi } from 'vitest';

/**
 * Shared PrismaService mock for the AuthService specs (split out of auth.service.spec.ts to keep
 * every file under the 1,000-line ceiling). RLS contexts pass through to the same mock.
 */
export function createAuthServiceMockPrisma(): any {
  const mockPrisma: any = {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    organization: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    userMembership: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    program: {
      create: vi.fn(),
    },
    programDefender: {
      create: vi.fn(),
    },
    organizationAuditHead: {
      findUnique: vi.fn().mockResolvedValue(null),
      update: vi.fn(),
      create: vi.fn().mockResolvedValue({ lastTenantSeqNo: 0n, lastTenantHash: '0'.repeat(64) }),
    },
    auditEvent: {
      create: vi.fn().mockResolvedValue({ id: 'evt-1' }),
    },
    session: {
      create: vi.fn(),
      findUnique: vi.fn(),
      deleteMany: vi.fn(),
    },
    $executeRawUnsafe: vi.fn().mockResolvedValue(1),
    $queryRawUnsafe: vi.fn().mockImplementation(async (query: string) =>
      query.includes('FROM bbt_core.auth_login_attempt_buckets')
        ? []
        : [{ attempt_count: 1, retry_after_seconds: 900 }],
    ),
    $transaction: vi.fn(async (cb) => cb(mockPrisma)),
  };
  // RLS contexts pass through to the same mock; membership/org/program reads are derived
  // from the last user.findUnique fixture (which nests memberships the way tests describe them).
  const lastUser = async () => mockPrisma.user.findUnique.mock.results.at(-1)?.value;
  mockPrisma.withUserContext = vi.fn(async (_id: string, cb: any) => cb(mockPrisma));
  mockPrisma.withTenantContext = vi.fn(async (_id: string, cb: any) => cb(mockPrisma));
  mockPrisma.userMembership.findMany = vi.fn(async () => (await lastUser())?.memberships ?? []);
  mockPrisma.programDefender.findMany = vi.fn(async () => (await lastUser())?.assignedPrograms ?? []);
  mockPrisma.organization.findUnique.mockImplementation(async (args: any) =>
    ((await lastUser())?.memberships ?? []).find((m: any) => m.organizationId === args?.where?.id)?.organization ?? null,
  );

  return mockPrisma;
}
