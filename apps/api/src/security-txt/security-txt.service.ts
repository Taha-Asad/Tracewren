import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ActorType, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  MAX_EXPIRES_DAYS,
  assertExpiresWindow,
  assertManifestSlug,
  buildSecurityTxtManifest,
  classifyExpiry,
  computeExpiresAt,
  parseManifestExpires,
  resolvePublicBaseUrl,
} from './security-txt.manifest.js';
import { verifyCleartextManifest } from './security-txt.verify.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** A signature dated further than this into the future is rejected (client clock skew allowance). */
const SIGNED_AT_FUTURE_SKEW_MS = 5 * 60 * 1000;

export type PublicSecurityTxtStatus = 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'KEY_REVOKED' | 'SIGNATURE_INVALID';

interface PublicLookupRow {
  program_slug: string;
  organization_name: string;
  organization_domain: string | null;
  domain_verified: boolean;
  security_txt_cleartext: string;
  security_txt_sha256: string;
  signer_fingerprint: string;
  signer_public_key: string;
  signed_at: Date;
  expires_at: Date;
}

export interface PublicSecurityTxtRecord {
  slug: string;
  organizationName: string;
  organizationDomain: string | null;
  domainVerified: boolean;
  signedManifest: string;
  manifestSha256: string;
  signerFingerprint: string;
  signerPublicKeyArmor: string;
  signedAt: string;
  expiresAt: string;
  status: PublicSecurityTxtStatus;
  daysRemaining: number;
  /** Where a researcher can independently compare the fingerprint, when the org domain is verified. */
  crossCheckUrl: string | null;
}

const PROGRAM_MANIFEST_SELECT = {
  id: true,
  slug: true,
  visibility: true,
  organizationId: true,
  securityTxtCleartext: true,
  securityTxtSha256: true,
  securityTxtSignerFingerprint: true,
  securityTxtSignedAt: true,
  securityTxtExpiresAt: true,
} as const;

@Injectable()
export class SecurityTxtService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private assertOwner(role: string | undefined): void {
    if (role !== 'ORG_OWNER') {
      throw new ForbiddenException('Only the organization owner can sign the security.txt manifest (FR-2.2).');
    }
  }

  private async loadProgram(tx: Prisma.TransactionClient, organizationId: string, programId: string) {
    const program = await tx.program.findFirst({
      where: { id: programId, organizationId },
      select: PROGRAM_MANIFEST_SELECT,
    });
    if (!program) {
      throw new NotFoundException('Program not found in this organization.');
    }
    return program;
  }

  /** Builds the exact text the owner must sign in the browser (FR-2.1/2.2). */
  async buildDraft(params: {
    organizationId: string;
    role: string | undefined;
    programId: string;
    expiresInDays: number;
    now?: Date;
  }) {
    this.assertOwner(params.role);
    const now = params.now ?? new Date();
    const baseUrl = resolvePublicBaseUrl();
    const expiresAt = computeExpiresAt(params.expiresInDays, now);
    const program = await this.prisma.withTenantContext(params.organizationId, (tx) =>
      this.loadProgram(tx, params.organizationId, params.programId),
    );
    if (program.visibility !== 'PUBLIC') {
      throw new BadRequestException('Only public programs publish a security.txt manifest.');
    }
    return {
      programId: program.id,
      slug: program.slug,
      expiresAt: expiresAt.toISOString(),
      manifest: buildSecurityTxtManifest({ baseUrl, slug: program.slug, expiresAt }),
    };
  }

  /**
   * Verifies a browser-signed manifest and stores it (FR-2.2/2.3). The server never sees a private key:
   * it checks the signature against the caller's own registered public keys, then checks that the signed
   * text is byte-for-byte the canonical manifest for this program with an allowed Expires.
   */
  async publish(params: {
    organizationId: string;
    organizationSlug: string;
    userId: string;
    role: string | undefined;
    programId: string;
    signedManifest: string;
    now?: Date;
  }) {
    this.assertOwner(params.role);
    const now = params.now ?? new Date();
    const baseUrl = resolvePublicBaseUrl();

    const keys = await this.prisma.userKey.findMany({
      where: { userId: params.userId, isActive: true, keyType: 'PRIMARY_SIGNING' },
      select: { fingerprint: true, publicKeyArmor: true },
    });
    // One normalized form is verified, hashed and stored, so the served bytes are exactly what was checked.
    const normalizedSigned =
      typeof params.signedManifest === 'string' ? params.signedManifest.replace(/\r\n/g, '\n').trim() + '\n' : '';
    const verified = await verifyCleartextManifest({
      signedManifest: normalizedSigned,
      candidates: keys,
    });

    if (verified.signedAt.getTime() > now.getTime() + SIGNED_AT_FUTURE_SKEW_MS) {
      throw new BadRequestException('Manifest signature is dated in the future; check the signing device clock.');
    }
    const signedText = verified.text.replace(/\r\n/g, '\n');
    const expiresAt = parseManifestExpires(signedText);
    assertExpiresWindow(expiresAt, now);
    if (expiresAt.getTime() - verified.signedAt.getTime() > MAX_EXPIRES_DAYS * DAY_MS + SIGNED_AT_FUTURE_SKEW_MS) {
      throw new BadRequestException(`Manifest Expires must be at most ${MAX_EXPIRES_DAYS} days after the signature date.`);
    }

    return this.prisma.withTenantContext(params.organizationId, async (tx) => {
      const program = await this.loadProgram(tx, params.organizationId, params.programId);
      if (program.visibility !== 'PUBLIC') {
        throw new BadRequestException('Only public programs publish a security.txt manifest.');
      }
      const expected = buildSecurityTxtManifest({ baseUrl, slug: program.slug, expiresAt });
      if (signedText !== expected) {
        throw new BadRequestException(
          'Signed text does not match the canonical security.txt for this program. Build a new draft and sign it unchanged.',
        );
      }

      const updated = await tx.program.updateMany({
        where: { id: program.id, organizationId: params.organizationId },
        data: {
          securityTxtCleartext: normalizedSigned,
          securityTxtSha256: verified.sha256,
          securityTxtSignerUserId: params.userId,
          securityTxtSignerFingerprint: verified.signerFingerprint,
          securityTxtSignerPublicKey: verified.signerPublicKeyArmor,
          securityTxtSignedAt: verified.signedAt,
          securityTxtExpiresAt: expiresAt,
        },
      });
      if (updated.count !== 1) {
        throw new InternalServerErrorException('Program manifest could not be stored.');
      }

      await this.audit.appendEvent(
        {
          organizationId: params.organizationId,
          organizationSlug: params.organizationSlug,
          actorType: ActorType.USER,
          actorUserId: params.userId,
          actorRoleCategory: 'ORG_OWNER',
          action: 'SECURITY_TXT_PUBLISHED',
          targetEntityType: 'PROGRAM',
          targetEntityId: program.id,
          evidencePayloadSha256: verified.sha256,
          timestamp: now,
        },
        tx,
      );

      const expiry = classifyExpiry(expiresAt, now);
      return {
        programId: program.id,
        slug: program.slug,
        published: true,
        signerFingerprint: verified.signerFingerprint,
        signedAt: verified.signedAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
        manifestSha256: verified.sha256,
        status: expiry.status,
        daysRemaining: expiry.daysRemaining,
      };
    });
  }

  /** Dashboard status for any active member of the organization, including the 30-day warning (FR-2.1). */
  async getStatus(params: { organizationId: string; programId: string; now?: Date }) {
    const now = params.now ?? new Date();
    const program = await this.prisma.withTenantContext(params.organizationId, (tx) =>
      this.loadProgram(tx, params.organizationId, params.programId),
    );
    if (!program.securityTxtCleartext || !program.securityTxtExpiresAt || !program.securityTxtSignerFingerprint) {
      return {
        programId: program.id,
        slug: program.slug,
        visibility: program.visibility,
        published: false,
        status: 'NOT_PUBLISHED' as const,
      };
    }
    const keyActive = await this.isSigningKeyActive(program.securityTxtSignerFingerprint);
    const expiry = classifyExpiry(program.securityTxtExpiresAt, now);
    return {
      programId: program.id,
      slug: program.slug,
      visibility: program.visibility,
      published: true,
      status: keyActive ? expiry.status : ('KEY_REVOKED' as const),
      daysRemaining: expiry.daysRemaining,
      signerFingerprint: program.securityTxtSignerFingerprint,
      signedAt: program.securityTxtSignedAt?.toISOString() ?? null,
      expiresAt: program.securityTxtExpiresAt.toISOString(),
      manifestSha256: program.securityTxtSha256,
      signedManifest: program.securityTxtCleartext,
    };
  }

  private async isSigningKeyActive(fingerprint: string): Promise<boolean> {
    const key = await this.prisma.userKey.findUnique({
      where: { fingerprint },
      select: { isActive: true },
    });
    return Boolean(key?.isActive);
  }

  /** Public lookup with a fresh server-side re-verification of the stored signature (FR-2.3). */
  async getPublicRecord(slug: string, now: Date = new Date()): Promise<PublicSecurityTxtRecord> {
    let cleanSlug: string;
    try {
      cleanSlug = assertManifestSlug(slug);
    } catch {
      throw new NotFoundException('No signed security.txt is published for this program.');
    }
    const rows = await this.prisma.$queryRaw<PublicLookupRow[]>`
      SELECT program_slug, organization_name, organization_domain, domain_verified,
             security_txt_cleartext, security_txt_sha256, signer_fingerprint, signer_public_key,
             signed_at, expires_at
      FROM bbt_core.fn_public_security_txt_lookup(${cleanSlug})`;
    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (!row) {
      throw new NotFoundException('No signed security.txt is published for this program.');
    }

    let status: PublicSecurityTxtStatus;
    let signatureValid = false;
    try {
      const verified = await verifyCleartextManifest({
        signedManifest: row.security_txt_cleartext,
        candidates: [{ fingerprint: row.signer_fingerprint, publicKeyArmor: row.signer_public_key }],
      });
      signatureValid = verified.signerFingerprint === row.signer_fingerprint;
    } catch {
      signatureValid = false;
    }
    const expiry = classifyExpiry(new Date(row.expires_at), now);
    if (!signatureValid) {
      status = 'SIGNATURE_INVALID';
    } else if (!(await this.isSigningKeyActive(row.signer_fingerprint))) {
      status = 'KEY_REVOKED';
    } else {
      status = expiry.status;
    }

    const domain = row.domain_verified && row.organization_domain ? row.organization_domain : null;
    return {
      slug: row.program_slug,
      organizationName: row.organization_name,
      organizationDomain: row.organization_domain,
      domainVerified: Boolean(row.domain_verified),
      signedManifest: row.security_txt_cleartext,
      manifestSha256: row.security_txt_sha256,
      signerFingerprint: row.signer_fingerprint,
      signerPublicKeyArmor: row.signer_public_key,
      signedAt: new Date(row.signed_at).toISOString(),
      expiresAt: new Date(row.expires_at).toISOString(),
      status,
      daysRemaining: expiry.daysRemaining,
      crossCheckUrl: domain ? `https://${domain}/.well-known/security.txt` : null,
    };
  }

  /**
   * The served file. Fails closed: an expired manifest, a revoked signing key or a signature that no
   * longer verifies is not served, because RFC 9116 §2.5.5 says a stale file must not be relied on.
   */
  async getPublicManifestText(slug: string, now: Date = new Date()): Promise<string> {
    const record = await this.getPublicRecord(slug, now);
    if (record.status === 'VALID' || record.status === 'EXPIRING_SOON') {
      return record.signedManifest;
    }
    const reason =
      record.status === 'EXPIRED'
        ? 'has expired'
        : record.status === 'KEY_REVOKED'
          ? 'was signed with a key that has since been revoked'
          : 'no longer verifies';
    throw new NotFoundException(`This program's security.txt ${reason}; the owner must sign a new one.`);
  }
}
