import { afterEach, describe, expect, it, vi } from 'vitest';
import { decryptTotpSecret, encryptTotpSecret } from './totp-encryption.js';

describe('TOTP seed encryption', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('encrypts seeds in a versioned envelope and decrypts them', () => {
    vi.stubEnv('TOTP_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'));

    const secret = 'JBSWY3DPEHPK3PXP';
    const encrypted = encryptTotpSecret(secret);

    expect(encrypted).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(encrypted).not.toContain(secret);
    expect(decryptTotpSecret(encrypted)).toBe(secret);
  });

  it('uses a fresh nonce for each encrypted seed', () => {
    vi.stubEnv('TOTP_ENCRYPTION_KEY', Buffer.alloc(32, 8).toString('base64'));

    expect(encryptTotpSecret('JBSWY3DPEHPK3PXP')).not.toBe(
      encryptTotpSecret('JBSWY3DPEHPK3PXP'),
    );
  });

  it('decrypts with the previous key during a controlled rotation', () => {
    vi.stubEnv('TOTP_ENCRYPTION_KEY', Buffer.alloc(32, 10).toString('base64'));
    const oldEnvelope = encryptTotpSecret('JBSWY3DPEHPK3PXP');

    vi.stubEnv('TOTP_ENCRYPTION_KEY', Buffer.alloc(32, 11).toString('base64'));
    vi.stubEnv('TOTP_ENCRYPTION_KEY_PREVIOUS', Buffer.alloc(32, 10).toString('base64'));

    expect(decryptTotpSecret(oldEnvelope)).toBe('JBSWY3DPEHPK3PXP');
    expect(decryptTotpSecret(encryptTotpSecret('JBSWY3DPEHPK3PXP'))).toBe('JBSWY3DPEHPK3PXP');
  });

  it('rejects tampered envelopes and plaintext legacy values', () => {
    vi.stubEnv('TOTP_ENCRYPTION_KEY', Buffer.alloc(32, 9).toString('base64'));
    const encrypted = encryptTotpSecret('JBSWY3DPEHPK3PXP');
    const [version, iv, tag, ciphertext] = encrypted.split('.');
    const changedTag = `${tag.startsWith('A') ? 'B' : 'A'}${tag.slice(1)}`;
    const altered = `${version}.${iv}.${changedTag}.${ciphertext}`;

    expect(() => decryptTotpSecret(altered)).toThrow();
    expect(() => decryptTotpSecret('JBSWY3DPEHPK3PXP')).toThrow();
  });

  it('requires a valid 32-byte Base64 key', () => {
    vi.stubEnv('TOTP_ENCRYPTION_KEY', Buffer.alloc(16, 1).toString('base64'));

    expect(() => encryptTotpSecret('JBSWY3DPEHPK3PXP')).toThrow(
      'TOTP_ENCRYPTION_KEY must encode exactly 32 bytes as Base64.',
    );
  });
});
