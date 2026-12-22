import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import * as openpgp from 'openpgp';
import { canonicalizeJson } from '../audit/jcs.util.js';

export type GuestMutationAction =
  | 'POST_COMMENT'
  | 'WITHDRAW_REPORT'
  | 'VERIFIED_RESEARCHER'
  | 'RETEST_FAILED'
  | 'REQUEST_CREDIT'
  | 'RESERVE_ATTACHMENT'
  | 'COMMIT_ATTACHMENT'
  | 'ROTATE_GUEST_TOKEN';

export interface GuestPopPayloadInput {
  reportId: string;
  stateVersion: number;
  action: GuestMutationAction;
  remediationRecordId?: string | null;
  payloadSha256: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
}

const MAX_TTL_MS = 5 * 60 * 1000; // 5 minutes per SRS FR-1.6f
const CLOCK_SKEW_MS = 60 * 1000;  // 60 seconds tolerance

/**
 * Builds the canonical RFC 8785 JCS string for guest Proof-of-Possession signing (SRS FR-1.6f).
 */
export function buildCanonicalGuestPopMessage(input: GuestPopPayloadInput): string {
  return canonicalizeJson({
    protocol: 'bbt-guest-pop-v1',
    report_id: input.reportId,
    state_version: input.stateVersion,
    action: input.action,
    remediation_record_id: input.remediationRecordId ?? null,
    payload_sha256: input.payloadSha256.toLowerCase(),
    nonce: input.nonce.toLowerCase(),
    issued_at: input.issuedAt,
    expires_at: input.expiresAt,
  });
}

/**
 * Header values cannot hold line breaks, so browsers send the armored signature as one line of base64 (G-28).
 * An armored value is still read as it is, for callers that are not limited to headers.
 */
export function readSignatureHeader(value: string | undefined): string | undefined {
  const text = value?.trim();
  if (!text || text.startsWith('-----BEGIN')) return text;
  if (text.length > 8192 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return undefined;
  return Buffer.from(text, 'base64').toString('utf8').trim();
}

/**
 * Verifies an RFC 9580 OpenPGP v6 detached Ed25519 signature (`X-Guest-Signature`) over
 * the canonical RFC 8785 JCS payload against `REPORT.guest_public_key` (SRS FR-1.6e–f).
 */
export async function verifyGuestDetachedSignature(params: {
  guestPublicKeyArmor: string;
  detachedSignatureArmor: string | undefined;
  payload: GuestPopPayloadInput;
  now?: Date;
}): Promise<{
  canonicalPayload: string;
  requestSha256: string;
  detachedSigSha256: string;
  expiresAtDate: Date;
}> {
  const { guestPublicKeyArmor, payload } = params;
  const detachedSignatureArmor = readSignatureHeader(params.detachedSignatureArmor);
  const nowMs = (params.now ?? new Date()).getTime();

  if (!detachedSignatureArmor?.trim()) {
    throw new UnauthorizedException('X-Guest-Signature detached OpenPGP v6 signature header is required.');
  }
  if (!/^[0-9a-f]{32}$/i.test(payload.nonce)) {
    throw new BadRequestException('Guest mutation nonce must be a 32-character hexadecimal 128-bit value.');
  }
  if (!/^[0-9a-f]{64}$/i.test(payload.payloadSha256)) {
    throw new BadRequestException('payloadSha256 must be a 64-character hexadecimal SHA-256 digest.');
  }

  const issuedMs = Date.parse(payload.issuedAt);
  const expiresMs = Date.parse(payload.expiresAt);
  if (Number.isNaN(issuedMs) || Number.isNaN(expiresMs)) {
    throw new BadRequestException('issuedAt and expiresAt must be valid ISO 8601 timestamps.');
  }
  if (expiresMs <= issuedMs || expiresMs - issuedMs > MAX_TTL_MS) {
    throw new BadRequestException('Guest signature TTL must be positive and at most 5 minutes (FR-1.6f).');
  }
  if (issuedMs > nowMs + CLOCK_SKEW_MS) {
    throw new UnauthorizedException('Guest signature issuedAt timestamp is too far in the future.');
  }
  if (expiresMs < nowMs - CLOCK_SKEW_MS) {
    throw new UnauthorizedException('Guest signature has expired.');
  }

  const canonicalPayload = buildCanonicalGuestPopMessage(payload);

  try {
    const [verificationKeys, signature, message] = await Promise.all([
      openpgp.readKey({ armoredKey: guestPublicKeyArmor }),
      openpgp.readSignature({ armoredSignature: detachedSignatureArmor.trim() }),
      openpgp.createMessage({ text: canonicalPayload }),
    ]);
    const verificationResult = await openpgp.verify({
      message,
      signature,
      verificationKeys,
    });
    if (!verificationResult.signatures.length) {
      throw new UnauthorizedException('Invalid X-Guest-Signature: no signature packets found.');
    }
    await verificationResult.signatures[0].verified;
  } catch (err) {
    if (err instanceof UnauthorizedException || err instanceof BadRequestException) throw err;
    throw new UnauthorizedException('Invalid X-Guest-Signature: OpenPGP v6 detached signature verification failed.');
  }

  return {
    canonicalPayload,
    requestSha256: createHash('sha256').update(canonicalPayload, 'utf8').digest('hex'),
    detachedSigSha256: createHash('sha256').update(detachedSignatureArmor.trim(), 'utf8').digest('hex'),
    expiresAtDate: new Date(expiresMs),
  };
}
