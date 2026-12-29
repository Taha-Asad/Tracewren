import { describe, it, expect, vi } from 'vitest';
import { PgThrottlerStorage } from './pg-throttler.storage.js';

describe('PgThrottlerStorage (FR-8.3)', () => {
  it('hashes throttlerName + key and maps active/blocked bucket rows', async () => {
    const future = new Date(Date.now() + 30_000);
    const blockedFuture = new Date(Date.now() + 60_000);
    const prisma = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ total_hits: 1, expires_at: future, blocked_until: null }])
        .mockResolvedValueOnce([{ total_hits: 6, expires_at: future, blocked_until: blockedFuture }]),
    };

    const storage = new PgThrottlerStorage(prisma as any);

    const first = await storage.increment('198.51.100.1:/api/reports/submit', 60_000, 5, 60_000, 'default');
    expect(first.totalHits).toBe(1);
    expect(first.isBlocked).toBe(false);
    expect(first.timeToExpire).toBeGreaterThanOrEqual(1);
    expect(first.timeToBlockExpire).toBe(0);

    const sixth = await storage.increment('198.51.100.1:/api/reports/submit', 60_000, 5, 60_000, 'default');
    expect(sixth.totalHits).toBe(6);
    expect(sixth.isBlocked).toBe(true);
    expect(sixth.timeToBlockExpire).toBeGreaterThanOrEqual(1);
  });

  it('fails closed when PostgreSQL returns no row', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValueOnce([]) };
    const storage = new PgThrottlerStorage(prisma as any);
    await expect(storage.increment('k', 60_000, 5, 60_000, 'default')).rejects.toThrow(
      'PgThrottlerStorage failed to return a rate-limit bucket row',
    );
  });
});
