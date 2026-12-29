import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import * as openpgp from 'openpgp';
import { MAX_SIGNED_MANIFEST_BYTES } from './security-txt.manifest.js';

export interface CandidateSigningKey {
  fingerprint: string;
  publicKeyArmor: string;
}

export interface VerifiedManifest {
  /** The signed text exactly as covered by the signature. */
  text: string;
  /** 64-hex v6 fingerprint of the primary key that made the signature. */
  signerFingerprint: string;
  signerPublicKeyArmor: string;
  signedAt: Date;
  sha256: string;
}

const CLEARTEXT_HEADER = '-----BEGIN PGP SIGNED MESSAGE-----';

export function sha256HexUtf8(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Verifies an OpenPGP cleartext-signed manifest (SRS FR-2.2/2.3) against a set of registered keys.
 * Fails closed: the message must be a cleartext signature, carry exactly one signature, verify
 * against one candidate key, and that key's computed fingerprint must equal the registered one.
 */
export async function verifyCleartextManifest(params: {
  signedManifest: string;
  candidates: CandidateSigningKey[];
}): Promise<VerifiedManifest> {
  const signed = typeof params.signedManifest === 'string' ? params.signedManifest : '';
  if (!signed.trim()) {
    throw new BadRequestException('A cleartext-signed manifest is required.');
  }
  if (Buffer.byteLength(signed, 'utf8') > MAX_SIGNED_MANIFEST_BYTES) {
    throw new BadRequestException('Signed manifest is too large.');
  }
  if (!signed.trimStart().startsWith(CLEARTEXT_HEADER)) {
    throw new BadRequestException('Manifest must be an OpenPGP cleartext signature (-----BEGIN PGP SIGNED MESSAGE-----).');
  }
  if (params.candidates.length === 0) {
    throw new UnauthorizedException('No active registered signing key is available for this account.');
  }

  let message: openpgp.CleartextMessage;
  try {
    message = await openpgp.readCleartextMessage({ cleartextMessage: signed });
  } catch {
    throw new BadRequestException('Manifest is not a well-formed OpenPGP cleartext signature.');
  }

  const keyed: Array<{ key: openpgp.PublicKey; fingerprint: string; armor: string }> = [];
  for (const c of params.candidates) {
    try {
      const key = await openpgp.readKey({ armoredKey: c.publicKeyArmor });
      const computed = key.getFingerprint().toLowerCase();
      // A stored row whose armor does not hash to its recorded fingerprint is never trusted.
      if (computed === c.fingerprint.toLowerCase() && /^[0-9a-f]{64}$/.test(computed)) {
        keyed.push({ key, fingerprint: computed, armor: c.publicKeyArmor.trim() });
      }
    } catch {
      // Unparseable stored key: skip it rather than trusting it.
    }
  }
  if (keyed.length === 0) {
    throw new UnauthorizedException('No registered signing key could be loaded for verification.');
  }

  let result: Awaited<ReturnType<typeof openpgp.verify>>;
  try {
    result = await openpgp.verify({
      message,
      verificationKeys: keyed.map((k) => k.key),
      expectSigned: true,
    });
  } catch {
    throw new UnauthorizedException('Manifest signature does not verify against your registered signing key.');
  }
  if (result.signatures.length !== 1) {
    throw new BadRequestException('Manifest must carry exactly one signature.');
  }

  const sigEntry = result.signatures[0];
  try {
    await sigEntry.verified;
  } catch {
    throw new UnauthorizedException('Manifest signature does not verify against your registered signing key.');
  }

  const signer = keyed.find((k) =>
    k.key.getKeys(sigEntry.keyID).length > 0,
  );
  if (!signer) {
    throw new UnauthorizedException('Manifest was signed by a key that is not registered to this account.');
  }

  const sigPacket = (await sigEntry.signature).packets[0];
  const created = sigPacket?.created instanceof Date ? sigPacket.created : null;
  if (!created || Number.isNaN(created.getTime())) {
    throw new BadRequestException('Manifest signature has no creation time.');
  }

  const text = String(result.data);
  return {
    text,
    signerFingerprint: signer.fingerprint,
    signerPublicKeyArmor: signer.armor,
    signedAt: created,
    sha256: sha256HexUtf8(signed),
  };
}
