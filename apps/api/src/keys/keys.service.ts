import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { MembershipRole, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';
import { RegisterUserKeyDto } from './dto/register-user-key.dto.js';

/**
 * Parses an ASCII-armored RFC 9580 v6 OpenPGP Public-Key Packet (Tag 6) and computes its
 * authoritative 64-hex SHA-256 fingerprint: SHA-256(0x9b || uint32BE(body.length) || body).
 */
export function computeOpenPgpV6FingerprintFromArmor(armor: string): string {
  const match = armor.match(
    /-----BEGIN PGP PUBLIC KEY BLOCK-----\r?\n([\s\S]+?)\r?\n-----END PGP PUBLIC KEY BLOCK-----/,
  );
  if (!match) {
    throw new BadRequestException('Invalid ASCII-armored OpenPGP public key block.');
  }

  // Strip armor header lines (up to first blank line if present) and optional =XXXX CRC24 line
  const rawLines = match[1].split(/\r?\n/);
  const blankIdx = rawLines.findIndex((line) => line.trim() === '');
  const bodyLines = (blankIdx >= 0 ? rawLines.slice(blankIdx + 1) : rawLines)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('='));

  const base64Str = bodyLines.join('');
  if (!base64Str || !/^[A-Za-z0-9+/]+=*$/.test(base64Str)) {
    throw new BadRequestException('OpenPGP public key armor contains invalid Radix-64 data.');
  }

  const bytes = Buffer.from(base64Str, 'base64');
  if (bytes.length < 8 || (bytes[0] & 0x80) === 0) {
    throw new BadRequestException('OpenPGP public key armor does not contain a valid OpenPGP packet header.');
  }

  // Parse first packet header (RFC 9580 §4.2: new-format bit 6 set -> tag = bytes[0] & 0x3f)
  const isNewFormat = (bytes[0] & 0x40) !== 0;
  let tag: number;
  let bodyOffset: number;
  let bodyLength: number;

  if (isNewFormat) {
    tag = bytes[0] & 0x3f;
    const lenOctet = bytes[1];
    if (lenOctet < 192) {
      bodyLength = lenOctet;
      bodyOffset = 2;
    } else if (lenOctet < 224) {
      bodyLength = ((lenOctet - 192) << 8) + bytes[2] + 192;
      bodyOffset = 3;
    } else if (lenOctet === 255) {
      bodyLength = bytes.readUInt32BE(2);
      bodyOffset = 6;
    } else {
      throw new BadRequestException('Partial-length OpenPGP public key packets are not supported.');
    }
  } else {
    tag = (bytes[0] >> 2) & 0x0f;
    const lenType = bytes[0] & 0x03;
    if (lenType === 0) {
      bodyLength = bytes[1];
      bodyOffset = 2;
    } else if (lenType === 1) {
      bodyLength = bytes.readUInt16BE(1);
      bodyOffset = 3;
    } else if (lenType === 2) {
      bodyLength = bytes.readUInt32BE(1);
      bodyOffset = 5;
    } else {
      throw new BadRequestException('Indeterminate-length OpenPGP public key packets are not supported.');
    }
  }

  if (tag !== 6 || bodyLength < 6 || bodyOffset + bodyLength > bytes.length) {
    throw new BadRequestException('OpenPGP armor must begin with a valid Public-Key Packet (Tag 6).');
  }

  const keyPacketBody = bytes.subarray(bodyOffset, bodyOffset + bodyLength);
  if (keyPacketBody.length < 42 || keyPacketBody[0] !== 6) {
    throw new BadRequestException('Only RFC 9580 OpenPGP v6 public keys with valid key material are accepted (FR-3.1).');
  }

  // RFC 9580 §5.5.2 v6 Public-Key Packet layout:
  // [0]: version (6), [1..4]: creation timestamp (uint32BE), [5]: algorithm ID,
  // [6..9]: public key material octet count (uint32BE), [10..10+len-1]: key material bytes.
  const creationTs = keyPacketBody.readUInt32BE(1);
  if (creationTs === 0) {
    throw new BadRequestException('OpenPGP v6 public key packet must include a non-zero creation timestamp.');
  }
  const algId = keyPacketBody[5];
  const ALLOWED_V6_ALGS = new Set([18, 22, 25, 27]); // ECDH, EdDSA legacy, X25519, Ed25519
  if (!ALLOWED_V6_ALGS.has(algId)) {
    throw new BadRequestException(`Unsupported OpenPGP v6 public key algorithm ID: ${algId}.`);
  }
  const keyMaterialLen = keyPacketBody.readUInt32BE(6);
  if (10 + keyMaterialLen !== keyPacketBody.length) {
    throw new BadRequestException(
      'OpenPGP v6 public key packet material length does not match packet body bounds.',
    );
  }
  const keyMat = keyPacketBody.subarray(10);

  // Algorithm-specific key material structural validation per RFC 9580 §5.5.5
  if (algId === 27 || algId === 25) {
    // Native Ed25519 (27) and X25519 (25): exact 32-octet raw public key
    if (keyMat.length !== 32) {
      throw new BadRequestException(
        `OpenPGP v6 algorithm ${algId} requires exactly 32 octets of key material (got ${keyMat.length}).`,
      );
    }
  } else if (algId === 22) {
    // Legacy EdDSA (22, RFC 9580 §5.5.5.5): Ed25519 OID + 0x40-prefixed 33-octet MPI (263 bits)
    if (keyMat.length < 4) throw new BadRequestException('Malformed legacy EdDSA key material.');
    const oidLen = keyMat[0];
    if (oidLen === 0 || oidLen === 0xff || 1 + oidLen + 2 > keyMat.length) {
      throw new BadRequestException('Malformed legacy EdDSA curve OID.');
    }
    const oidHex = keyMat.subarray(1, 1 + oidLen).toString('hex');
    if (oidHex !== '2b06010401da470f01') {
      throw new BadRequestException(`Unsupported legacy EdDSA curve OID: ${oidHex}.`);
    }
    const mpiBits = keyMat.readUInt16BE(1 + oidLen);
    const mpiOctets = Math.ceil(mpiBits / 8);
    const mpiStart = 1 + oidLen + 2;
    if (mpiBits !== 263 || mpiStart + mpiOctets !== keyMat.length || keyMat[mpiStart] !== 0x40) {
      throw new BadRequestException('Malformed legacy EdDSA Ed25519 MPI public point (expected 0x40 prefix, 263 bits).');
    }
  } else if (algId === 18) {
    // ECDH (18, RFC 9580 §5.5.5.6): supported curve OID + canonical point encoding + valid KDF params
    const ECDH_CURVES: Record<string, { bits: number; prefix: number }> = {
      '2b060104019755010501': { bits: 263, prefix: 0x40 }, // Curve25519
      '2a8648ce3d030107': { bits: 515, prefix: 0x04 },     // NIST P-256
      '2b81040022': { bits: 771, prefix: 0x04 },           // NIST P-384
      '2b81040023': { bits: 1059, prefix: 0x04 },          // NIST P-521
    };
    if (keyMat.length < 8) throw new BadRequestException('Malformed ECDH key material.');
    const oidLen = keyMat[0];
    if (oidLen === 0 || oidLen === 0xff || 1 + oidLen + 2 > keyMat.length) {
      throw new BadRequestException('Malformed ECDH curve OID.');
    }
    const oidHex = keyMat.subarray(1, 1 + oidLen).toString('hex');
    const curveSpec = ECDH_CURVES[oidHex];
    if (!curveSpec) {
      throw new BadRequestException(`Unsupported ECDH curve OID: ${oidHex}.`);
    }
    const mpiBits = keyMat.readUInt16BE(1 + oidLen);
    const mpiOctets = Math.ceil(mpiBits / 8);
    const mpiStart = 1 + oidLen + 2;
    const kdfOffset = mpiStart + mpiOctets;
    if (mpiBits !== curveSpec.bits || kdfOffset >= keyMat.length || keyMat[mpiStart] !== curveSpec.prefix) {
      throw new BadRequestException('Malformed ECDH MPI public point for selected curve.');
    }
    const kdfLen = keyMat[kdfOffset];
    const kdfHashAlg = keyMat[kdfOffset + 2];
    const kdfSymAlg = keyMat[kdfOffset + 3];
    const VALID_KDF_HASH = new Set([8, 9, 10, 12, 14]); // SHA2-256/384/512, SHA3-256/512
    const VALID_KDF_SYM = new Set([7, 8, 9]);           // AES-128/192/256
    if (
      kdfLen !== 3 ||
      kdfOffset + 1 + kdfLen !== keyMat.length ||
      keyMat[kdfOffset + 1] !== 0x01 ||
      !VALID_KDF_HASH.has(kdfHashAlg) ||
      !VALID_KDF_SYM.has(kdfSymAlg)
    ) {
      throw new BadRequestException('Malformed ECDH KDF parameters.');
    }
  }

  const prefix = Buffer.alloc(5);
  prefix[0] = 0x9b;
  prefix.writeUInt32BE(keyPacketBody.length, 1);
  return createHash('sha256').update(prefix).update(keyPacketBody).digest('hex');
}

@Injectable()
export class KeysService {
  constructor(private readonly prisma: PrismaService) {}

  private async runWithTenant<T>(
    organizationId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.withTenantContext(organizationId, fn);
  }

  /** Registers an RFC 9580 v6 Curve25519 public key after cryptographically verifying its fingerprint (FR-3.1). */
  async registerUserKey(userId: string, dto: RegisterUserKeyDto) {
    const normalizedFingerprint = dto.fingerprint.toLowerCase().trim();
    const computedFingerprint = computeOpenPgpV6FingerprintFromArmor(dto.publicKeyArmor);
    if (computedFingerprint !== normalizedFingerprint) {
      throw new BadRequestException(
        'Supplied fingerprint does not match the parsed RFC 9580 v6 OpenPGP public key packet.',
      );
    }

    const existing = await this.prisma.userKey.findUnique({
      where: { fingerprint: normalizedFingerprint },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException('A key with this SHA-256 fingerprint is already registered.');
    }

    return this.prisma.userKey.create({
      data: {
        userId,
        keyType: dto.keyType ?? 'PRIMARY_SIGNING',
        publicKeyArmor: dto.publicKeyArmor.trim(),
        encryptedPrivateKeyBackup: dto.encryptedPrivateKeyBackup ?? null,
        fingerprint: normalizedFingerprint,
        isActive: true,
      },
      select: {
        id: true,
        keyType: true,
        fingerprint: true,
        isActive: true,
        createdAt: true,
      },
    });
  }

  /** Lists all keys registered to the authenticated user. */
  async listUserKeys(userId: string) {
    return this.prisma.userKey.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        keyType: true,
        fingerprint: true,
        publicKeyArmor: true,
        isActive: true,
        createdAt: true,
        revokedAt: true,
      },
    });
  }

  /**
   * Serves the public OpenPGP ASCII-armored keyring for a PUBLIC, activated program
   * (`GET /api/v1/programs/:slug/pgp-key.asc`, SRS FR-2.3 / FR-3.3a).
   */
  async getProgramPublicKeyringArmor(slug: string): Promise<string> {
    const cleanSlug = slug.toLowerCase().trim();
    let programOrgId: string | undefined;
    let programId: string | undefined;
    let recipientSetVersion = 1;
    let recoveryPublicKey = '';
    let resolvedSlug = cleanSlug;

    // 1. Use RLS-safe SECURITY DEFINER lookup (FR-8.2c) when connected to PostgreSQL
    const hasDefinerQuery = typeof (this.prisma as any).$queryRaw === 'function';
    if (hasDefinerQuery) {
      const rows = await this.prisma.$queryRaw<
        Array<{
          program_id: string;
          organization_id: string;
          slug: string;
          recipient_set_version: number;
          recovery_public_key: string;
        }>
      >`SELECT program_id, organization_id, slug, recipient_set_version, recovery_public_key FROM bbt_core.fn_public_program_keyring_lookup(${cleanSlug})`;
      if (!Array.isArray(rows) || rows.length === 0) {
        throw new NotFoundException(`Public PGP keyring for program '${cleanSlug}' is unavailable.`);
      }
      programId = rows[0].program_id;
      programOrgId = rows[0].organization_id;
      resolvedSlug = rows[0].slug;
      recipientSetVersion = rows[0].recipient_set_version;
      recoveryPublicKey = rows[0].recovery_public_key;
    }

    let defenderKeyBlocks: string[] = [];
    if (programId && programOrgId) {
      // Load active program defenders inside transaction-local RLS tenant context
      defenderKeyBlocks = await this.runWithTenant(programOrgId, async (tx) => {
        const defenders = await tx.programDefender.findMany({
          where: { programId, organizationId: programOrgId, isActive: true },
          select: {
            user: {
              select: {
                keys: { where: { isActive: true }, select: { publicKeyArmor: true } },
              },
            },
          },
        });
        return defenders
          .flatMap((d) => d.user?.keys ?? [])
          .map((k) => k.publicKeyArmor?.trim() || '')
          .filter((a) => a.includes('-----BEGIN PGP PUBLIC KEY BLOCK-----'));
      });
    } else {
      const program = await this.prisma.program.findFirst({
        where: {
          slug: cleanSlug,
          visibility: 'PUBLIC',
          organization: { onboardingCompletedAt: { not: null } },
        },
        select: {
          id: true,
          organizationId: true,
          slug: true,
          recipientSetVersion: true,
          recoveryPublicKey: true,
          defenders: {
            where: { isActive: true },
            select: {
              user: {
                select: {
                  keys: {
                    where: { isActive: true },
                    select: { publicKeyArmor: true, fingerprint: true },
                  },
                },
              },
            },
          },
        },
      });
      if (!program) {
        throw new NotFoundException(`Public PGP keyring for program '${cleanSlug}' is unavailable.`);
      }
      resolvedSlug = program.slug;
      recipientSetVersion = program.recipientSetVersion;
      recoveryPublicKey = program.recoveryPublicKey;
      defenderKeyBlocks = (program.defenders ?? [])
        .flatMap((d) => d.user?.keys ?? [])
        .map((k) => k.publicKeyArmor?.trim() || '')
        .filter((a) => a.includes('-----BEGIN PGP PUBLIC KEY BLOCK-----'));
    }

    // SRS FR-3.3a / FR-3.6: a valid armored program recovery key is mandatory before publishing a keyring
    if (!recoveryPublicKey?.includes('-----BEGIN PGP PUBLIC KEY BLOCK-----')) {
      throw new NotFoundException(
        `Program '${cleanSlug}' has not published an armored Master Recovery Public Key yet.`,
      );
    }

    const armorBlocks: string[] = [recoveryPublicKey.trim(), ...defenderKeyBlocks];
    return `# BugBountyTracker Program Keyring: ${resolvedSlug} (recipient_set_version=${recipientSetVersion})\n\n${armorBlocks.join('\n\n')}\n`;
  }

  /**
   * The keyring of the program a report belongs to, public or not (G-30). The caller has already proven access to
   * the report, so a reply can be sealed even after its program became invitation-only.
   */
  async getReportKeyringArmor(organizationId: string, reportId: string): Promise<string> {
    const report = await this.runWithTenant(organizationId, (tx) => tx.report.findFirst({ where: { id: reportId, organizationId }, select: { programId: true } }));
    if (!report) throw new NotFoundException('That report does not exist.');
    return this.getInvitedProgramKeyringArmor(organizationId, report.programId);
  }

  /** The same keyring for an invitation-only program; the caller has already checked the invitation (FR-1.5b). */
  async getInvitedProgramKeyringArmor(organizationId: string, programId: string): Promise<string> {
    const program = await this.runWithTenant(organizationId, (tx) =>
      tx.program.findFirst({
        where: { id: programId, organizationId },
        select: {
          slug: true,
          recipientSetVersion: true,
          recoveryPublicKey: true,
          defenders: {
            where: { isActive: true },
            select: { user: { select: { keys: { where: { isActive: true }, select: { publicKeyArmor: true } } } } },
          },
        },
      }),
    );
    if (!program?.recoveryPublicKey?.includes('-----BEGIN PGP PUBLIC KEY BLOCK-----')) {
      throw new NotFoundException('This program has not published its encryption keys yet.');
    }
    const team = program.defenders.flatMap((d) => d.user.keys).map((k) => k.publicKeyArmor.trim());
    const blocks = [program.recoveryPublicKey.trim(), ...team];
    return `# BugBountyTracker Program Keyring: ${program.slug} (recipient_set_version=${program.recipientSetVersion})\n\n${blocks.join('\n\n')}\n`;
  }

  /**
   * Returns a REPORT_RECIPIENT-gated, Class-C-stripped report view (SRS FR-1.2b).
   * - ORG_READONLY and non-CLASS_C recipients never receive Class C fields (riskRationaleCiphertext,
   *   REVIEWER_INTERNAL messages, or CVSS internalNotesCiphertext).
   * - Unassigned defenders not in REPORT_RECIPIENT receive Class A metadata only (403 on ciphertext view).
   */
  async getRecipientScopedReport(
    reportId: string,
    organizationId: string,
    userId: string,
    membershipRole?: MembershipRole | string,
  ) {
    return this.runWithTenant(organizationId, async (tx) => {
      const report = await tx.report.findFirst({
        where: { id: reportId, organizationId },
        include: {
          recipients: { where: { userId } },
          messages: { orderBy: { createdAt: 'asc' } },
          cvssHistory: { orderBy: { createdAt: 'desc' } },
        },
      });
      if (!report) {
        throw new NotFoundException(`Report '${reportId}' not found.`);
      }

      const isHunter = report.hunterId === userId;
      const isOwner = membershipRole === MembershipRole.ORG_OWNER;
      const isReadOnly = membershipRole === MembershipRole.ORG_READONLY;
      const recipientLanes = new Set((report.recipients ?? []).map((r) => r.recipientLane));
      const hasClassB = isHunter || isOwner || recipientLanes.has('CLASS_B') || recipientLanes.has('CLASS_C');
      const hasClassC = !isReadOnly && !isHunter && (isOwner || recipientLanes.has('CLASS_C'));

      if (!hasClassB && !isReadOnly) {
        throw new ForbiddenException('Caller is not an authorized REPORT_RECIPIENT for this report.');
      }

      return {
        id: report.id,
        organizationId: report.organizationId,
        programId: report.programId,
        state: report.state,
        stateVersion: report.stateVersion,
        operationalLabel: report.operationalLabel,
        assetScope: report.assetScope,
        cvssVector: report.cvssVector,
        cvssScore: report.cvssScore,
        // Class B: only for authorized recipients (never for ORG_READONLY)
        titleCiphertext: hasClassB && !isReadOnly ? report.titleCiphertext : null,
        encryptedPayload: hasClassB && !isReadOnly ? report.encryptedPayload : null,
        // Class C: strictly stripped for ORG_READONLY, hunters, and non-CLASS_C recipients
        riskRationaleCiphertext: hasClassC ? report.riskRationaleCiphertext : null,
        messages: (report.messages ?? [])
          .filter((m) => (m.lane === 'REVIEWER_INTERNAL' ? hasClassC : hasClassB && !isReadOnly))
          .map((m) => ({
            id: m.id,
            lane: m.lane,
            senderActorType: m.senderActorType,
            encryptedBody: m.encryptedBody,
            createdAt: m.createdAt,
          })),
        cvssHistory: (report.cvssHistory ?? []).map((h) => ({
          id: h.id,
          newVector: h.newVector,
          newScore: h.newScore,
          explanationCiphertext: hasClassB && !isReadOnly ? h.explanationCiphertext : null,
          internalNotesCiphertext: hasClassC ? h.internalNotesCiphertext : null,
          createdAt: h.createdAt,
        })),
      };
    });
  }
}
