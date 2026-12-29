import { describe, expect, it, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { revokeUserKeyEverywhere } from './key-revocation.js';

const ORG_A = '00000000-0000-4000-8000-00000000000a';
const ORG_B = '00000000-0000-4000-8000-00000000000b';
const FP = 'f'.repeat(64);

function setup(defendersByOrg: Record<string, string[]>, bindings: string[] = ['r-2', 'r-1', 'r-1']) {
  const calls: string[] = [];
  const makeTx = (orgId: string) => ({
    programDefender: { findMany: vi.fn().mockResolvedValue((defendersByOrg[orgId] ?? []).map((programId) => ({ programId }))) },
    $queryRaw: vi.fn().mockImplementation(async (sql: TemplateStringsArray) => {
      calls.push(sql.join('?'));
      return [];
    }),
    program: { update: vi.fn().mockImplementation(async ({ where }: { where: { id: string } }) => ({ id: where.id, recipientSetVersion: 5 })) },
    reportRecipient: {
      findMany: vi.fn().mockResolvedValue(bindings.map((reportId) => ({ reportId }))),
      deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
    organization: { findUnique: vi.fn().mockResolvedValue({ slug: 'acme' }) },
  });
  const txs: Record<string, ReturnType<typeof makeTx>> = {};
  const prisma = {
    userKey: {
      findFirst: vi.fn().mockResolvedValue({ id: 'k-1', isActive: true, fingerprint: FP }),
      update: vi.fn().mockResolvedValue({}),
    },
    withTenantContext: vi.fn(async (orgId: string, fn: (tx: unknown) => unknown) => {
      txs[orgId] = makeTx(orgId);
      return fn(txs[orgId]);
    }),
  };
  const audit = { appendEvent: vi.fn().mockResolvedValue({}) };
  return { prisma, audit, txs, calls };
}

describe('revokeUserKeyEverywhere (FR-3.8a 3)', () => {
  it('removes the key from reports in every organization, bumps versions and revokes last', async () => {
    const { prisma, audit, txs, calls } = setup({ [ORG_A]: ['p-2', 'p-1'], [ORG_B]: [] });
    const res = await revokeUserKeyEverywhere(prisma as never, audit as never, {
      userId: 'u-1',
      keyId: 'k-1',
      organizationIds: [ORG_B, ORG_A, 'not-a-uuid', ORG_A],
    });
    expect(prisma.withTenantContext.mock.calls.map((c) => c[0])).toEqual([ORG_A, ORG_B]);
    expect(res.organizations).toEqual([
      {
        organizationId: ORG_A,
        programs: [
          { programId: 'p-1', recipientSetVersion: 5 },
          { programId: 'p-2', recipientSetVersion: 5 },
        ],
        affectedReportIds: ['r-1', 'r-2'],
        removedRecipients: 2,
      },
    ]);
    expect(res.rewrapRequired).toBe(true);
    expect(calls[0]).toMatch(/ORDER BY id ASC\s+FOR UPDATE/);
    expect(txs[ORG_A].reportRecipient.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u-1', keyFingerprint: FP, reportId: { in: ['r-1', 'r-2'] } },
    });
    expect(audit.appendEvent).toHaveBeenCalledTimes(1);
    expect(audit.appendEvent.mock.calls[0][0]).toMatchObject({ action: 'USER_KEY_REVOKED', organizationSlug: 'acme' });
    expect(prisma.userKey.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'k-1' } }));
    // The key is revoked only after every organization was processed.
    expect(prisma.userKey.update.mock.invocationCallOrder[0]).toBeGreaterThan(
      prisma.withTenantContext.mock.invocationCallOrder.at(-1)!,
    );
  });

  it('does not revoke the key when an organization step fails, so the run can be repeated', async () => {
    const { prisma, audit } = setup({ [ORG_A]: ['p-1'] });
    audit.appendEvent.mockRejectedValueOnce(new Error('audit down'));
    await expect(
      revokeUserKeyEverywhere(prisma as never, audit as never, { userId: 'u-1', keyId: 'k-1', organizationIds: [ORG_A] }),
    ).rejects.toThrow('audit down');
    expect(prisma.userKey.update).not.toHaveBeenCalled();
  });

  it('is idempotent for an already revoked key and 404s for someone else\'s key', async () => {
    const { prisma, audit } = setup({});
    prisma.userKey.findFirst.mockResolvedValueOnce({ id: 'k-1', isActive: false, fingerprint: FP });
    await expect(
      revokeUserKeyEverywhere(prisma as never, audit as never, { userId: 'u-1', keyId: 'k-1', organizationIds: [ORG_A] }),
    ).resolves.toMatchObject({ alreadyRevoked: true, rewrapRequired: false });
    prisma.userKey.findFirst.mockResolvedValueOnce(null);
    await expect(
      revokeUserKeyEverywhere(prisma as never, audit as never, { userId: 'u-1', keyId: 'k-x', organizationIds: [] }),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.withTenantContext).not.toHaveBeenCalled();
  });
});
