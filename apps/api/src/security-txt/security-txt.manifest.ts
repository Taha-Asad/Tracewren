import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';

/** RFC 9116 §2.5.5: Expires must be less than a year away; SRS FR-2.1 caps it at 365 days from signing. */
export const MAX_EXPIRES_DAYS = 365;
/** SRS FR-2.1: the owner dashboard warns this many days before the manifest expires. */
export const EXPIRY_WARNING_DAYS = 30;
/** A draft is signed in the browser a little after it was built; allow this much slack on the 365-day cap. */
export const EXPIRES_PUBLISH_SKEW_MS = 60 * 60 * 1000;
/** Upper bound on a signed manifest body accepted from a client. */
export const MAX_SIGNED_MANIFEST_BYTES = 16 * 1024;

const DAY_MS = 24 * 60 * 60 * 1000;
const SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{0,79}$/;
const EXPIRES_LINE_REGEX = /^Expires: (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z)$/;

export type SecurityTxtStatus = 'VALID' | 'EXPIRING_SOON' | 'EXPIRED';

/**
 * Resolves the public origin used in manifest URIs from APP_URL.
 * Production must use an https origin: a signed manifest pointing at localhost or plain http
 * would advertise an unusable or downgradeable contact channel.
 */
export function resolvePublicBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env.APP_URL || '').trim();
  const isProduction = env.NODE_ENV === 'production';
  if (!raw) {
    if (isProduction) {
      throw new ServiceUnavailableException('APP_URL must be configured before security.txt manifests can be signed.');
    }
    return 'http://localhost:3000';
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ServiceUnavailableException('APP_URL is not a valid absolute URL.');
  }
  if (url.protocol !== 'https:' && (isProduction || url.protocol !== 'http:')) {
    throw new ServiceUnavailableException('APP_URL must use https in production.');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new ServiceUnavailableException('APP_URL must be a bare origin without credentials, query or fragment.');
  }
  return url.origin;
}

export function assertManifestSlug(slug: string): string {
  const clean = typeof slug === 'string' ? slug.trim().toLowerCase() : '';
  if (!SLUG_REGEX.test(clean)) {
    throw new BadRequestException('Program slug is not valid for a security.txt manifest.');
  }
  return clean;
}

/** Truncates to whole seconds so the Expires line has one canonical spelling. */
export function computeExpiresAt(expiresInDays: number, now: Date = new Date()): Date {
  if (!Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > MAX_EXPIRES_DAYS) {
    throw new BadRequestException(`expiresInDays must be an integer from 1 to ${MAX_EXPIRES_DAYS}.`);
  }
  const ms = now.getTime() + expiresInDays * DAY_MS;
  return new Date(Math.floor(ms / 1000) * 1000);
}

/**
 * Builds the canonical RFC 9116 manifest text for a program (SRS FR-2.1). Every value is derived from
 * the server-side origin and the validated slug, so the text contains no user-controlled free text.
 */
export function buildSecurityTxtManifest(params: { baseUrl: string; slug: string; expiresAt: Date }): string {
  const slug = assertManifestSlug(params.slug);
  const base = params.baseUrl.replace(/\/+$/, '');
  const programUrl = `${base}/programs/${slug}`;
  const apiUrl = `${base}/api/v1/programs/${slug}`;
  return [
    `Contact: ${programUrl}`,
    `Expires: ${params.expiresAt.toISOString()}`,
    `Encryption: ${apiUrl}/pgp-key.asc`,
    `Policy: ${programUrl}`,
    `Acknowledgments: ${programUrl}#acknowledgments`,
    'Preferred-Languages: en',
    `Canonical: ${apiUrl}/security.txt`,
    '',
  ].join('\n');
}

/** Extracts the single Expires directive from manifest text; rejects zero or duplicate Expires lines. */
export function parseManifestExpires(text: string): Date {
  const matches = text
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.startsWith('Expires:'));
  if (matches.length !== 1) {
    throw new BadRequestException('Manifest must contain exactly one Expires directive.');
  }
  const m = EXPIRES_LINE_REGEX.exec(matches[0]);
  if (!m) {
    throw new BadRequestException('Manifest Expires directive must be an ISO 8601 UTC timestamp.');
  }
  const date = new Date(m[1]);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestException('Manifest Expires directive is not a valid date.');
  }
  return date;
}

/** Expires must be in the future and at most 365 days (plus signing slack) from now. */
export function assertExpiresWindow(expiresAt: Date, now: Date = new Date()): void {
  const delta = expiresAt.getTime() - now.getTime();
  if (delta <= 0) {
    throw new BadRequestException('Manifest Expires is in the past; build a new draft and sign it again.');
  }
  if (delta > MAX_EXPIRES_DAYS * DAY_MS + EXPIRES_PUBLISH_SKEW_MS) {
    throw new BadRequestException(`Manifest Expires must be at most ${MAX_EXPIRES_DAYS} days from signing.`);
  }
}

export function classifyExpiry(expiresAt: Date, now: Date = new Date()): { status: SecurityTxtStatus; daysRemaining: number } {
  const delta = expiresAt.getTime() - now.getTime();
  const daysRemaining = Math.floor(delta / DAY_MS);
  if (delta <= 0) return { status: 'EXPIRED', daysRemaining: 0 };
  if (daysRemaining < EXPIRY_WARNING_DAYS) return { status: 'EXPIRING_SOON', daysRemaining };
  return { status: 'VALID', daysRemaining };
}
