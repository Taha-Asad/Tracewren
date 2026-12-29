import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const LEGAL_DOCUMENTS = { terms: 'TERMS', privacy: 'PRIVACY' } as const;
export type LegalSlug = keyof typeof LEGAL_DOCUMENTS;

export interface LegalDocument {
  document: (typeof LEGAL_DOCUMENTS)[LegalSlug];
  version: string;
  markdown: string;
  sha256: string;
}

/** Reads a published document, or null while the owner has not supplied one. See apps/api/legal/README.md. */
export function readLegalDocument(slug: LegalSlug): LegalDocument | null {
  const dir = process.env.LEGAL_DIR?.trim() || join(process.cwd(), 'legal');
  let raw: string;
  try {
    raw = readFileSync(join(dir, `${slug}.md`), 'utf8');
  } catch {
    return null;
  }
  const newline = raw.indexOf('\n');
  const version = /^version:\s*(\S{1,40})\s*$/i.exec(newline === -1 ? raw : raw.slice(0, newline))?.[1];
  const markdown = newline === -1 ? '' : raw.slice(newline + 1).trim();
  if (!version || !markdown) return null;
  return { document: LEGAL_DOCUMENTS[slug], version, markdown, sha256: createHash('sha256').update(raw, 'utf8').digest('hex') };
}

export interface ConsentInput {
  acceptedTermsVersion?: string;
  acceptedPrivacyVersion?: string;
}

/** Every published document must be accepted in its current version. Unpublished ones are not mentioned at all. */
export function requireConsent(input: ConsentInput): LegalDocument[] {
  const wanted: Array<[LegalSlug, string | undefined]> = [
    ['terms', input.acceptedTermsVersion],
    ['privacy', input.acceptedPrivacyVersion],
  ];
  return wanted.flatMap(([slug, accepted]) => {
    const current = readLegalDocument(slug);
    if (!current) return [];
    if (accepted !== current.version) {
      throw new BadRequestException({
        code: 'CONSENT_REQUIRED',
        message: `Read and accept the current ${slug === 'terms' ? 'Terms of Use' : 'Privacy Policy'} to continue.`,
      });
    }
    return [current];
  });
}

export async function recordConsent(tx: Prisma.TransactionClient, userId: string, documents: LegalDocument[]): Promise<void> {
  if (documents.length === 0) return;
  await tx.userConsent.createMany({
    data: documents.map((d) => ({ userId, document: d.document, version: d.version, textSha256: d.sha256 })),
  });
}
