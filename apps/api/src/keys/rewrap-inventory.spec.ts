import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { getRewrapInventory, listPendingRewraps } from './rewrap-inventory.js';

function prismaWith(tx: Record<string, unknown>) {
  return { withTenantContext: vi.fn(async (_org: string, fn: (t: unknown) => unknown) => fn(tx)) };
}

const row = (id: string, version: number, programVersion: number, bound: boolean) => ({
  id,
  displayId: id.toUpperCase(),
  programId: 'p-1',
  reportRecipientVersion: version,
  program: { slug: 'core', recipientSetVersion: programVersion },
  recipients: bound ? [{ id: 'b' }] : [],
});

describe('rewrap inventory (FR-3.8b)', () => {
  it('lists only stale reports; admins see all, other defenders only those they can re-encrypt', async () => {
    const tx = { report: { findMany: vi.fn().mockResolvedValue([row('r1', 2, 3, false), row('r2', 3, 3, true), row('r3', 1, 3, true)]) } };
    const admin = await listPendingRewraps(prismaWith(tx) as never, 'org', 'u', 'ORG_ADMIN');
    expect(admin.map((r) => [r.reportId, r.callerCanRewrap])).toEqual([['r1', false], ['r3', true]]);
    const defender = await listPendingRewraps(prismaWith(tx) as never, 'org', 'u', 'ORG_DEFENDER');
    expect(defender.map((r) => r.reportId)).toEqual(['r3']);
  });

  it('refuses the inventory to anyone without a key binding on the report', async () => {
    const tx = {
      report: { findFirst: vi.fn().mockResolvedValue({ id: 'r1', programId: 'p-1', recipients: [], transitionJustifications: [] }) },
      program: { findFirst: vi.fn() },
    };
    await expect(getRewrapInventory(prismaWith(tx) as never, 'org', 'r1', 'owner')).rejects.toThrow(ForbiddenException);
    expect(tx.program.findFirst).not.toHaveBeenCalled();
  });

  it('returns ciphertexts and the current public keys, never the caller binding', async () => {
    const tx = {
      report: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'r1', programId: 'p-1', titleCiphertext: 'T', guestPublicKey: 'G', recipients: [{ id: 'b' }],
          transitionJustifications: [{ id: 'j1', justificationCiphertext: 'J' }],
        }),
      },
      program: {
        findFirst: vi.fn().mockResolvedValue({
          slug: 'core', recipientSetVersion: 4, recoveryPublicKey: 'R',
          defenders: [{ userId: 'u1', user: { keys: [{ fingerprint: 'AB', publicKeyArmor: 'K' }] } }, { userId: 'u2', user: { keys: [] } }],
        }),
      },
    };
    const inv = await getRewrapInventory(prismaWith(tx) as never, 'org', 'r1', 'u1');
    expect(inv).toMatchObject({
      targetRecipientSetVersion: 4,
      recoveryPublicKey: 'R',
      researcherKeyAvailable: true,
      justifications: [{ id: 'j1', justificationCiphertext: 'J' }],
      defenderKeys: [{ userId: 'u1', fingerprint: 'ab', publicKeyArmor: 'K' }],
    });
    expect(inv).not.toHaveProperty('recipients');
  });
});
