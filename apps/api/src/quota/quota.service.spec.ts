import { describe, it, expect, vi } from 'vitest';
import { QuotaService, MiB } from './quota.service.js';

function serviceWith(org: Record<string, bigint>) {
  const tx = { organization: { findUniqueOrThrow: vi.fn().mockResolvedValue(org) } };
  const prisma = { withTenantContext: vi.fn(async (_id: string, fn: (t: unknown) => unknown) => fn(tx)) };
  return new QuotaService(prisma as never, { appendEvent: vi.fn() } as never);
}
const base = {
  dbIntakeQuotaBytes: 20n * MiB, dbReserveQuotaBytes: 6n * MiB, emergencyReserveGrantedBytes: 0n,
  r2UsedBytes: 0n, storageQuotaBytes: 1024n * MiB,
};

describe('FR-8.4 usage warnings', () => {
  it.each([
    [{ dbIntakeBytesUsed: 0n, dbReserveBytesUsed: 0n }, []],
    [{ dbIntakeBytesUsed: 18n * MiB, dbReserveBytesUsed: 0n }, ['INTAKE_QUOTA_90_PERCENT']],
    [{ dbIntakeBytesUsed: 19n * MiB, dbReserveBytesUsed: 0n }, ['NEW_REPORT_INTAKE_QUOTA_EXCEEDED']],
    [{ dbIntakeBytesUsed: 0n, dbReserveBytesUsed: 5_033_165n }, ['SECURITY_RESERVE_80_PERCENT']],
    [{ dbIntakeBytesUsed: 0n, dbReserveBytesUsed: 5_984_256n }, ['SECURITY_RESERVE_PRIORITY0_ONLY']],
    [{ dbIntakeBytesUsed: 0n, dbReserveBytesUsed: 6n * MiB }, ['READ_ONLY_CAPACITY_LOCK']],
  ])('usage %o warns %o', async (used, warnings) => {
    const res = await serviceWith({ ...base, ...used }).getUsage('11111111-1111-4111-8111-111111111111');
    expect(res.warnings).toEqual(warnings);
  });

  it('refuses a grant from a non-owner or without fresh MFA before touching the database', async () => {
    const svc = serviceWith({ ...base, dbIntakeBytesUsed: 0n, dbReserveBytesUsed: 0n });
    await expect(svc.grantEmergencyReserve('o', 's', { userId: 'u', role: 'ORG_ADMIN', mfaVerifiedAt: new Date() })).rejects.toThrow(/owner/);
    await expect(svc.grantEmergencyReserve('o', 's', { userId: 'u', role: 'ORG_OWNER', mfaVerifiedAt: new Date(Date.now() - 11 * 60_000) })).rejects.toThrow();
  });
});
