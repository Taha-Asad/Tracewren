const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(): string {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error('A cryptographically secure random number generator is required for TOTP setup.');
  }

  const randomBytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return Array.from(randomBytes, (value) => BASE32_ALPHABET[value & 0x1f]).join('');
}
