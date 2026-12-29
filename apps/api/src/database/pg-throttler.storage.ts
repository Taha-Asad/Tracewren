import * as crypto from 'crypto';
import type { ThrottlerStorage } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface.js';
import type { PrismaService } from './prisma.service.js';

interface BucketRow {
  total_hits: number;
  expires_at: Date | string;
  blocked_until: Date | string | null;
}

/**
 * Shared PostgreSQL-backed ThrottlerStorage (FR-8.3).
 *
 * Uses a single atomic INSERT ... ON CONFLICT DO UPDATE statement against
 * bbt_core.rate_limit_buckets so multiple API replicas enforce consistent
 * rate limits with zero in-memory fallback.
 */
export class PgThrottlerStorage implements ThrottlerStorage {
  constructor(private readonly prisma: PrismaService) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const now = new Date();
    const ttlMs = Math.max(1_000, Math.floor(ttl));
    const blockMs = blockDuration > 0 ? Math.floor(blockDuration) : ttlMs;
    const nextExpiresAt = new Date(now.getTime() + ttlMs);
    const nextBlockedUntil = new Date(now.getTime() + blockMs);
    const bucketKey = crypto
      .createHash('sha256')
      .update(`${throttlerName}:${key}`)
      .digest('hex');

    const rows = await this.prisma.$queryRaw<BucketRow[]>`
      INSERT INTO bbt_core.rate_limit_buckets (
        bucket_key,
        total_hits,
        expires_at,
        blocked_until,
        updated_at
      )
      VALUES (
        ${bucketKey},
        1,
        ${nextExpiresAt},
        CASE WHEN 1 > ${limit} THEN ${nextBlockedUntil} ELSE NULL END,
        ${now}
      )
      ON CONFLICT (bucket_key) DO UPDATE SET
        total_hits = CASE
          WHEN bbt_core.rate_limit_buckets.expires_at <= ${now}
            AND (bbt_core.rate_limit_buckets.blocked_until IS NULL OR bbt_core.rate_limit_buckets.blocked_until <= ${now})
            THEN 1
          ELSE bbt_core.rate_limit_buckets.total_hits + 1
        END,
        expires_at = CASE
          WHEN bbt_core.rate_limit_buckets.expires_at <= ${now}
            AND (bbt_core.rate_limit_buckets.blocked_until IS NULL OR bbt_core.rate_limit_buckets.blocked_until <= ${now})
            THEN ${nextExpiresAt}
          ELSE bbt_core.rate_limit_buckets.expires_at
        END,
        blocked_until = CASE
          WHEN bbt_core.rate_limit_buckets.expires_at <= ${now}
            AND (bbt_core.rate_limit_buckets.blocked_until IS NULL OR bbt_core.rate_limit_buckets.blocked_until <= ${now})
            THEN CASE WHEN 1 > ${limit} THEN ${nextBlockedUntil} ELSE NULL END
          WHEN bbt_core.rate_limit_buckets.blocked_until IS NOT NULL AND bbt_core.rate_limit_buckets.blocked_until > ${now}
            THEN bbt_core.rate_limit_buckets.blocked_until
          WHEN bbt_core.rate_limit_buckets.total_hits + 1 > ${limit}
            THEN ${nextBlockedUntil}
          ELSE NULL
        END,
        updated_at = ${now}
      RETURNING total_hits, expires_at, blocked_until;
    `;

    const row = rows[0];
    if (!row) {
      throw new Error('PgThrottlerStorage failed to return a rate-limit bucket row.');
    }

    const expiresAtMs = new Date(row.expires_at).getTime();
    const blockedUntilMs = row.blocked_until ? new Date(row.blocked_until).getTime() : 0;
    const nowMs = now.getTime();
    const timeToExpire = Math.max(1, Math.ceil((expiresAtMs - nowMs) / 1000));
    const isBlocked = blockedUntilMs > nowMs;
    const timeToBlockExpire = isBlocked ? Math.max(1, Math.ceil((blockedUntilMs - nowMs) / 1000)) : 0;

    return {
      totalHits: Number(row.total_hits),
      timeToExpire,
      isBlocked,
      timeToBlockExpire,
    };
  }
}
