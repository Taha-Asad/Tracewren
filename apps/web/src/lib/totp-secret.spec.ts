import { describe, expect, it } from 'vitest';
import { generateTotpSecret } from './totp-secret';

describe('generateTotpSecret', () => {
  it('generates distinct 160-bit Base32 secrets using the browser CSPRNG', () => {
    const first = generateTotpSecret();
    const second = generateTotpSecret();

    expect(first).toMatch(/^[A-Z2-7]{32}$/);
    expect(second).toMatch(/^[A-Z2-7]{32}$/);
    expect(second).not.toBe(first);
  });
});
