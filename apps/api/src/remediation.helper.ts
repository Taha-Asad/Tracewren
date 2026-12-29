import { BadRequestException } from '@nestjs/common';
import { RemediationEvidenceType } from '@prisma/client';
import * as crypto from 'crypto';

export interface ValidatedConfigSnapshot {
  evidenceType: RemediationEvidenceType;
  configHash: string | null;
  configArtifactCiphertext: string | null;
}

/**
 * Validates FR-6.3 Configuration Snapshot remediation evidence:
 * - Requires an ASCII-armored OpenPGP encrypted artifact (`-----BEGIN PGP MESSAGE-----`)
 * - Enforces <= 256 KiB (262,144 UTF-8 bytes) ceiling on `configArtifactCiphertext`
 * - Requires an explicit 64-hex SHA-256 `configHash` of the plaintext configuration snapshot
 *   computed client-side before encryption.
 *
 * Zero-Knowledge Trust Boundary (Audit #113 F1):
 * Because the backend never possesses defender/researcher private keys, it CANNOT decrypt
 * `configArtifactCiphertext` to independently recompute the plaintext SHA-256 digest.
 * Instead, the browser computes `configHash = sha256(plaintext)` prior to OpenPGP v6 encryption,
 * and the server enforces: (1) valid OpenPGP armor <= 256 KiB, (2) valid 64-hex `configHash`,
 * and (3) `configHash !== sha256(configArtifactCiphertext)` to reject accidental ciphertext hashing.
 * Decrypting clients verify `sha256(decryptedPlaintext) === configHash` on read.
 */
export function validateRemediationEvidence(body: {
  evidenceType?: string;
  configHash?: string;
  configArtifactCiphertext?: string;
}): ValidatedConfigSnapshot {
  const isConfig =
    body.evidenceType === RemediationEvidenceType.CONFIG_INFRASTRUCTURE ||
    body.evidenceType === 'CONFIG_SNAPSHOT';
  if (!isConfig) {
    return {
      evidenceType: RemediationEvidenceType.CODE_COMMIT,
      configHash: null,
      configArtifactCiphertext: null,
    };
  }

  const artifact = typeof body.configArtifactCiphertext === 'string' ? body.configArtifactCiphertext.trim() : '';
  if (!artifact) {
    throw new BadRequestException(
      'CONFIG_INFRASTRUCTURE remediation requires an OpenPGP v6 encrypted configArtifactCiphertext (FR-6.3).',
    );
  }
  if (
    !artifact.startsWith('-----BEGIN PGP MESSAGE-----') ||
    !artifact.endsWith('-----END PGP MESSAGE-----')
  ) {
    throw new BadRequestException(
      'Configuration snapshot artifact must be OpenPGP v6 ASCII-armored ciphertext (raw plaintext is forbidden by FR-6.3).',
    );
  }
  if (Buffer.byteLength(artifact, 'utf8') > 262_144) {
    throw new BadRequestException('Configuration snapshot artifact exceeds the 256 KiB FR-6.3 ciphertext limit.');
  }

  const suppliedHash = typeof body.configHash === 'string' ? body.configHash.trim().toLowerCase() : '';
  if (!/^[0-9a-f]{64}$/.test(suppliedHash)) {
    throw new BadRequestException(
      'CONFIG_INFRASTRUCTURE remediation requires a 64-hex SHA-256 configHash of the plaintext snapshot (FR-6.3).',
    );
  }
  const ciphertextHash = crypto.createHash('sha256').update(artifact, 'utf8').digest('hex');
  if (suppliedHash === ciphertextHash) {
    throw new BadRequestException(
      'configHash must be the SHA-256 digest of the plaintext configuration snapshot, not the encrypted ciphertext (FR-6.3).',
    );
  }

  return {
    evidenceType: RemediationEvidenceType.CONFIG_INFRASTRUCTURE,
    configHash: suppliedHash,
    configArtifactCiphertext: artifact,
  };
}
