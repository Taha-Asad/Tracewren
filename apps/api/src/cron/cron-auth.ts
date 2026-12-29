import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Hourly cron authentication contract (SRS Section 2.6): X-Cron-Timestamp (epoch seconds, +-300 s)
 * and X-Cron-Signature = "sha256=" + hex(HMAC_SHA256(CRON_HMAC_SECRET, timestamp + "." + rawBody)).
 * Verified before any database work. No bearer token is accepted for cron.
 */
export const CRON_REPLAY_WINDOW_SEC = 300;
const MIN_SECRET_BYTES = 32;
const TIMESTAMP_PATTERN = /^\d{1,12}$/;
const SIGNATURE_PATTERN = /^sha256=([0-9a-f]{64})$/;

export function loadCronSecret(env: NodeJS.ProcessEnv = process.env): Buffer {
  const secret = env.CRON_HMAC_SECRET ?? '';
  const bytes = Buffer.from(secret, 'utf8');
  if (bytes.length < MIN_SECRET_BYTES) {
    // Fail closed: an unset or short secret disables the scheduler instead of weakening it.
    throw new ServiceUnavailableException('Lifecycle scheduler is not configured.');
  }
  return bytes;
}

export function signCronRequest(secret: Buffer | string, timestamp: string, rawBody: Buffer | string): string {
  const mac = createHmac('sha256', secret);
  mac.update(`${timestamp}.`);
  mac.update(rawBody);
  return `sha256=${mac.digest('hex')}`;
}

export function verifyCronRequest(params: {
  secret: Buffer;
  timestampHeader: string | string[] | undefined;
  signatureHeader: string | string[] | undefined;
  rawBody: Buffer;
  nowSec?: number;
}): void {
  const { timestampHeader, signatureHeader } = params;
  if (typeof timestampHeader !== 'string' || typeof signatureHeader !== 'string') {
    throw new UnauthorizedException('Missing cron authentication headers.');
  }
  if (!TIMESTAMP_PATTERN.test(timestampHeader)) {
    throw new UnauthorizedException('Malformed cron timestamp.');
  }
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - Number(timestampHeader)) > CRON_REPLAY_WINDOW_SEC) {
    throw new UnauthorizedException('Cron timestamp outside the replay window.');
  }
  const match = SIGNATURE_PATTERN.exec(signatureHeader);
  if (!match) {
    throw new UnauthorizedException('Malformed cron signature.');
  }
  const expected = Buffer.from(signCronRequest(params.secret, timestampHeader, params.rawBody).slice(7), 'hex');
  const provided = Buffer.from(match[1], 'hex');
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    throw new UnauthorizedException('Invalid cron signature.');
  }
}
