import { createHmac, timingSafeEqual } from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * Decodes an RFC 4648 Base32 secret (ignoring spaces and '=' padding).
 */
export function decodeBase32(secret: string): Buffer | null {
  const clean = secret.toUpperCase().replace(/[\s=]+/g, '');
  if (!clean || !/^[A-Z2-7]+$/.test(clean)) {
    return null;
  }

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

export function isValidTotpSecret(secret: string | null | undefined): boolean {
  const decoded = secret ? decodeBase32(secret) : null;
  return Boolean(decoded?.length);
}

/**
 * Computes a 6-digit RFC 6238 HMAC-SHA1 TOTP code for a given time step counter.
 */
export function computeTotpAtCounter(key: Buffer, counter: number): string {
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % 1_000_000;
  return otp.toString().padStart(6, '0');
}

/**
 * Generates the current 6-digit RFC 6238 TOTP code for a Base32 secret.
 */
export function generateTotpCode(secret: string, nowMs = Date.now()): string {
  const key = decodeBase32(secret);
  if (!key) {
    throw new Error('Invalid Base32 TOTP secret.');
  }
  const counter = Math.floor(nowMs / 1000 / 30);
  return computeTotpAtCounter(key, counter);
}

/**
 * Verifies a 6-digit RFC 6238 TOTP code against a Base32 secret with +/- 1 step clock-skew tolerance.
 */
export function verifyTotpCode(
  secret: string | null | undefined,
  code: string,
  nowMs = Date.now(),
): boolean {
  return matchTotpCounter(secret, code, nowMs) !== null;
}

export function matchTotpCounter(
  secret: string | null | undefined,
  code: string,
  nowMs = Date.now(),
): number | null {
  const cleanCode = (code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    return null;
  }
  if (!secret) {
    return null;
  }

  const key = decodeBase32(secret);
  if (!key || key.length === 0) {
    return null;
  }

  const currentCounter = Math.floor(nowMs / 1000 / 30);
  const candidateBuf = Buffer.from(cleanCode, 'utf8');

  for (let delta = -1; delta <= 1; delta += 1) {
    const expected = computeTotpAtCounter(key, currentCounter + delta);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      expectedBuf.length === candidateBuf.length &&
      timingSafeEqual(expectedBuf, candidateBuf)
    ) {
      return currentCounter + delta;
    }
  }

  return null;
}
