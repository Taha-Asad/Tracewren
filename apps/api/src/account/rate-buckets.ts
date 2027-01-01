import { HttpException, HttpStatus } from '@nestjs/common';
import { createHash } from 'crypto';
import type { PrismaService } from '../database/prisma.service.js';

const bucketKey = (scope: string, value: string) => createHash('sha256').update(`${scope}:${value}`).digest('hex');

/** Forgets the counted attempts, for example after a right answer. */
export async function clearAuthBucket(prisma: PrismaService, scope: string, value: string): Promise<void> {
  await prisma.$executeRawUnsafe(`DELETE FROM bbt_core.auth_login_attempt_buckets WHERE key_hash = $1`, bucketKey(scope, value));
}

/**
 * Counts an attempt in the shared 15-minute auth buckets (auth_login_attempt_buckets) and throws 429 past the limit.
 * Bucket keys are hashed with a scope prefix, so these never collide with the login buckets.
 */
export async function consumeAuthBucket(prisma: PrismaService, scope: string, value: string, limit: number): Promise<void> {
  const keyHash = bucketKey(scope, value);
  const rows = await prisma.$queryRawUnsafe<Array<{ attempt_count: number; retry_after_seconds: number }>>(
    `INSERT INTO bbt_core.auth_login_attempt_buckets (key_hash, attempt_count, window_started_at, updated_at) VALUES ($1, 1, now(), now()) ON CONFLICT (key_hash) DO UPDATE SET attempt_count = CASE WHEN bbt_core.auth_login_attempt_buckets.window_started_at <= now() - interval '15 minutes' THEN 1 ELSE bbt_core.auth_login_attempt_buckets.attempt_count + 1 END, window_started_at = CASE WHEN bbt_core.auth_login_attempt_buckets.window_started_at <= now() - interval '15 minutes' THEN now() ELSE bbt_core.auth_login_attempt_buckets.window_started_at END, updated_at = now() RETURNING attempt_count, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (window_started_at + interval '15 minutes' - now()))))::int AS retry_after_seconds`,
    keyHash,
  );
  const count = Number(rows[0]?.attempt_count ?? 0);
  if (count > limit) {
    throw new HttpException(
      { message: 'Too many attempts. Please retry later.', retryAfterSeconds: Number(rows[0]?.retry_after_seconds ?? 60) },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
