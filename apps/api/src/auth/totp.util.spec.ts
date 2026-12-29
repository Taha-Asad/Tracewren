import { describe, expect, it } from 'vitest';
import { computeTotpAtCounter, decodeBase32, matchTotpCounter } from './totp.util.js';

describe('matchTotpCounter', () => {
  it('returns the exact accepted counter for atomic replay consumption', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const counter = 56_000_000;
    const secretBytes = decodeBase32(secret);
    expect(secretBytes).not.toBeNull();
    const code = computeTotpAtCounter(secretBytes!, counter);

    expect(matchTotpCounter(secret, code, counter * 30_000)).toBe(counter);
  });

  it('returns null for a code outside the accepted counter window', () => {
    expect(matchTotpCounter('JBSWY3DPEHPK3PXP', 'not-a-code', 1_700_000_000_000)).toBeNull();
  });
});
