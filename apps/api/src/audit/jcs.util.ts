import { createHash, randomBytes } from 'node:crypto';

/**
 * Deterministic RFC 8785 JSON Canonicalization Scheme (JCS) serializer.
 * - Sorts object keys lexicographically by UTF-16 code units (matching ECMAScript sort).
 * - Omits `undefined` object properties, normalizes `-0` to `0`, and rejects `NaN`/`Infinity`.
 * - Serializes BigInt values as base-10 integer literals to match PostgreSQL BIGINT JSON representation.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'bigint') {
    return value.toString(10);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error('RFC 8785 JCS cannot serialize non-finite numbers (NaN/Infinity).');
    }
    return Object.is(value, -0) ? '0' : JSON.stringify(value);
  }
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => (item === undefined ? 'null' : canonicalizeJson(item)));
    return `[${items.join(',')}]`;
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((k) => record[k] !== undefined)
      .sort();
    const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(record[k])}`);
    return `{${entries.join(',')}}`;
  }
  throw new Error(`Unsupported value type in RFC 8785 JCS: ${typeof value}`);
}

export function sha256Hex(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

/** Generates a 128-bit (32-hex) CSPRNG salt per SRS FR-8.5c. */
export function generateSaltHex(): string {
  return randomBytes(16).toString('hex');
}

/**
 * SRS FR-8.5c Domain-Separated Salted Commitment:
 * Commit(field, salt_hex, val) = SHA-256(RFC8785_JCS({ domain: "bbt-commit-v1", field, salt_hex, value }))
 */
export function computeSaltedCommitment(
  field: string,
  saltHex: string,
  value: unknown,
): string {
  const canonical = canonicalizeJson({
    domain: 'bbt-commit-v1',
    field,
    salt_hex: saltHex,
    value,
  });
  return sha256Hex(canonical);
}
