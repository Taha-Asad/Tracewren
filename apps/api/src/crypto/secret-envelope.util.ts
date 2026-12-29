import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const ENVELOPE_VERSION = 'v1';
const GITHUB_AAD = Buffer.from('bbt:github-pat:v1', 'utf8');

function resolveGithubCipherKey(): Buffer {
  const raw = process.env.GITHUB_TOKEN_ENCRYPTION_KEY || process.env.TOTP_ENCRYPTION_KEY;
  if (raw) {
    const key = Buffer.from(raw, 'base64');
    if (key.length === 32) return key;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('GITHUB_TOKEN_ENCRYPTION_KEY (32-byte Base64) is required in production.');
  }
  return createHash('sha256').update('bbt-dev-github-pat-key').digest();
}

/** Encrypts a GitHub PAT with AES-256-GCM (reversible server-side for private-repo checks, never exposed to clients). */
export function encryptGithubPat(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', resolveGithubCipherKey(), iv);
  cipher.setAAD(GITHUB_AAD);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [ENVELOPE_VERSION, iv.toString('base64url'), tag.toString('base64url'), ct.toString('base64url')].join('.');
}

/** Decrypts a stored AES-256-GCM GitHub PAT envelope for server-side GitHub REST API calls. */
export function decryptGithubPat(envelope: string): string {
  const parts = envelope.split('.');
  if (parts.length !== 4 || parts[0] !== ENVELOPE_VERSION) {
    throw new Error('Unsupported GitHub PAT envelope.');
  }
  const decipher = createDecipheriv('aes-256-gcm', resolveGithubCipherKey(), Buffer.from(parts[1], 'base64url'));
  decipher.setAAD(GITHUB_AAD);
  decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64url')), decipher.final()]).toString('utf8');
}

// BR-5.3: the organization's Slack-compatible webhook URL is a bearer secret. Same key, separate AAD, so an
// envelope can never be swapped between the GitHub token and webhook columns.
const SLACK_AAD = Buffer.from('bbt:slack-webhook:v1', 'utf8');

export function encryptSlackWebhook(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', resolveGithubCipherKey(), iv);
  cipher.setAAD(SLACK_AAD);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [ENVELOPE_VERSION, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.');
}

export function decryptSlackWebhook(envelope: string): string {
  const parts = envelope.split('.');
  if (parts.length !== 4 || parts[0] !== ENVELOPE_VERSION) throw new Error('Unsupported webhook envelope.');
  const decipher = createDecipheriv('aes-256-gcm', resolveGithubCipherKey(), Buffer.from(parts[1], 'base64url'));
  decipher.setAAD(SLACK_AAD);
  decipher.setAuthTag(Buffer.from(parts[2], 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64url')), decipher.final()]).toString('utf8');
}
