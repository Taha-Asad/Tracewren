import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { isValidTotpSecret } from './totp.util.js';

const ENVELOPE_VERSION = 'v1';
const PURPOSE = Buffer.from('bbt:totp-secret:v1', 'utf8');
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function encryptionKey(encoded = process.env.TOTP_ENCRYPTION_KEY): Buffer {
  if (!encoded || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    throw new Error('TOTP_ENCRYPTION_KEY must encode exactly 32 bytes as Base64.');
  }

  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) {
    throw new Error('TOTP_ENCRYPTION_KEY must encode exactly 32 bytes as Base64.');
  }
  return key;
}

export function isTotpSecretEnvelope(value: string): boolean {
  return value.startsWith(`${ENVELOPE_VERSION}.`);
}

export function encryptTotpSecret(secret: string): string {
  if (!isValidTotpSecret(secret)) {
    throw new Error('TOTP secret must be a valid Base32 seed.');
  }

  const normalizedSecret = secret.toUpperCase().replace(/[\s=]+/g, '');
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(PURPOSE);
  const ciphertext = Buffer.concat([cipher.update(normalizedSecret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [ENVELOPE_VERSION, iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
}

export function decryptTotpSecret(envelope: string): string {
  const parts = envelope.split('.');
  if (parts.length !== 4 || parts[0] !== ENVELOPE_VERSION) {
    throw new Error('Unsupported TOTP secret envelope.');
  }

  const [, encodedIv, encodedTag, encodedCiphertext] = parts;
  if (![encodedIv, encodedTag, encodedCiphertext].every((part) => /^[A-Za-z0-9_-]+$/.test(part))) {
    throw new Error('Malformed TOTP secret envelope.');
  }

  const iv = Buffer.from(encodedIv, 'base64url');
  const tag = Buffer.from(encodedTag, 'base64url');
  const ciphertext = Buffer.from(encodedCiphertext, 'base64url');
  if (iv.length !== IV_LENGTH || tag.length !== AUTH_TAG_LENGTH || ciphertext.length === 0) {
    throw new Error('Malformed TOTP secret envelope.');
  }

  const keys = [process.env.TOTP_ENCRYPTION_KEY, process.env.TOTP_ENCRYPTION_KEY_PREVIOUS]
    .filter((value): value is string => Boolean(value));
  let plaintext: string | undefined;

  for (const encodedKey of keys) {
    try {
      const decipher = createDecipheriv('aes-256-gcm', encryptionKey(encodedKey), iv);
      decipher.setAAD(PURPOSE);
      decipher.setAuthTag(tag);
      plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      break;
    } catch {
      // During an explicit rotation, try the previous key after the active key.
    }
  }

  if (!plaintext || !isValidTotpSecret(plaintext)) {
    throw new Error('Unable to decrypt TOTP secret with configured keys.');
  }
  return plaintext;
}
