import { NotFoundException } from '@nestjs/common';
import { resolvePublicBaseUrl } from './security-txt.manifest.js';

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/**
 * The service's own RFC 9116 file. Every address comes from configuration (APP_URL, SECURITY_CONTACT_EMAIL), so it
 * can never point at a domain the owner does not run. Without a contact there is honestly no file to serve.
 */
export function buildServiceSecurityTxt(env: NodeJS.ProcessEnv = process.env, now = new Date()): string {
  const contact = env.SECURITY_CONTACT_EMAIL?.trim() ?? '';
  if (!EMAIL_RE.test(contact)) throw new NotFoundException('No security contact is configured for this service.');
  const base = resolvePublicBaseUrl(env);
  // Half a year ahead of the start of today: always valid, and stable within a day.
  const expires = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 180));
  return [`Contact: mailto:${contact}`, `Expires: ${expires.toISOString().replace('.000Z', 'Z')}`, 'Preferred-Languages: en', `Canonical: ${base}/.well-known/security.txt`, ''].join('\n');
}
