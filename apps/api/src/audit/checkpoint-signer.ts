import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  verify as cryptoVerify,
  type KeyObject,
} from 'node:crypto';
import { canonicalizeJson } from './jcs.util.js';

export interface CheckpointPublicKeyEntry {
  checkpoint_key_id: string;
  algorithm: 'Ed25519';
  public_key_hex: string;
  valid_from: string;
  valid_until: string | null;
}

export interface CheckpointReceiptPayload {
  checkpoint_key_id: string;
  organization_slug: string;
  org_commitment: string;
  tenant_seq_no: string;
  event_digest: string;
  tenant_row_hash: string;
  report_id: string | null;
  report_seq_no: string | null;
  report_chain_hash: string | null;
  timestamp_iso8601: string;
}

// PKCS#8 DER prefix for a 32-byte raw Ed25519 private seed (RFC 8410)
const ED25519_PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
// SPKI DER prefix for a 32-byte raw Ed25519 public key (RFC 8410)
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

function parseEd25519PrivateKey(raw: string): KeyObject {
  const trimmed = raw.trim();
  if (trimmed.includes('BEGIN PRIVATE KEY')) {
    return createPrivateKey({ key: trimmed, format: 'pem' });
  }
  if (/^[0-9a-f]{64}$/i.test(trimmed)) {
    const der = Buffer.concat([ED25519_PKCS8_PREFIX, Buffer.from(trimmed, 'hex')]);
    return createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  }
  const asBuf = Buffer.from(trimmed, 'base64');
  if (asBuf.length === 32) {
    const der = Buffer.concat([ED25519_PKCS8_PREFIX, asBuf]);
    return createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  }
  throw new Error(
    'AUDIT_CHECKPOINT_PRIVATE_KEY must be an Ed25519 PEM private key or 32-byte hex/base64 seed.',
  );
}

export function extractRawEd25519PublicHex(publicKey: KeyObject): string {
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  if (spki.length !== ED25519_SPKI_PREFIX.length + 32) {
    throw new Error('Unexpected Ed25519 SPKI key length.');
  }
  return spki.subarray(ED25519_SPKI_PREFIX.length).toString('hex');
}

export function publicKeyFromRawHex(publicKeyHex: string): KeyObject {
  if (!/^[0-9a-f]{64}$/i.test(publicKeyHex)) {
    throw new Error('Ed25519 public key must be 64 hex characters.');
  }
  const der = Buffer.concat([ED25519_SPKI_PREFIX, Buffer.from(publicKeyHex, 'hex')]);
  return createPublicKey({ key: der, format: 'der', type: 'spki' });
}

export class CheckpointSigner {
  private cachedKeyEnv: string | undefined;
  private privateKey: KeyObject | null = null;
  private publicKeyHex = '';
  private keyId = 'bbt-ckpt-dev-1';
  private validFrom = new Date().toISOString();

  private ensureKeyLoaded(): void {
    const envKey = process.env.AUDIT_CHECKPOINT_PRIVATE_KEY;
    const envKeyId = process.env.AUDIT_CHECKPOINT_KEY_ID?.trim();

    if (this.privateKey && this.cachedKeyEnv === envKey) {
      if (envKeyId) this.keyId = envKeyId;
      return;
    }

    if (envKey && envKey.trim().length > 0) {
      const priv = parseEd25519PrivateKey(envKey);
      const pub = createPublicKey(priv);
      this.privateKey = priv;
      this.publicKeyHex = extractRawEd25519PublicHex(pub);
      this.keyId = envKeyId || 'bbt-ckpt-prod-1';
      this.validFrom = process.env.AUDIT_CHECKPOINT_VALID_FROM || '2026-01-01T00:00:00.000Z';
      this.cachedKeyEnv = envKey;
      return;
    }

    if (process.env.NODE_ENV === 'production') {
      throw new Error('AUDIT_CHECKPOINT_PRIVATE_KEY is required in production.');
    }

    // Non-production ephemeral Ed25519 keypair for local/test execution
    const pair = generateKeyPairSync('ed25519');
    this.privateKey = pair.privateKey;
    this.publicKeyHex = extractRawEd25519PublicHex(pair.publicKey);
    this.keyId = envKeyId || 'bbt-ckpt-dev-1';
    this.validFrom = new Date().toISOString();
    this.cachedKeyEnv = envKey;
  }

  getActiveKeyId(): string {
    this.ensureKeyLoaded();
    return this.keyId;
  }

  /** Returns active + optional rotated public checkpoint keys (SRS FR-8.5d). */
  getPublicKeys(): CheckpointPublicKeyEntry[] {
    this.ensureKeyLoaded();
    const keys: CheckpointPublicKeyEntry[] = [
      {
        checkpoint_key_id: this.keyId,
        algorithm: 'Ed25519',
        public_key_hex: this.publicKeyHex,
        valid_from: this.validFrom,
        valid_until: null,
      },
    ];

    const previousJson = process.env.AUDIT_CHECKPOINT_PREVIOUS_KEYS_JSON;
    if (previousJson) {
      try {
        const parsed = JSON.parse(previousJson);
        if (Array.isArray(parsed)) {
          for (const entry of parsed) {
            if (
              entry &&
              typeof entry.checkpoint_key_id === 'string' &&
              typeof entry.public_key_hex === 'string' &&
              /^[0-9a-f]{64}$/i.test(entry.public_key_hex)
            ) {
              keys.push({
                checkpoint_key_id: entry.checkpoint_key_id,
                algorithm: 'Ed25519',
                public_key_hex: entry.public_key_hex.toLowerCase(),
                valid_from: typeof entry.valid_from === 'string' ? entry.valid_from : '2026-01-01T00:00:00.000Z',
                valid_until: typeof entry.valid_until === 'string' ? entry.valid_until : null,
              });
            }
          }
        }
      } catch {
        // Ignore malformed optional rotation history JSON
      }
    }

    return keys;
  }

  /** Signs RFC8785_JCS(payload) with Ed25519 and returns 128-char hex signature. */
  signReceipt(payload: CheckpointReceiptPayload): { checkpointKeyId: string; signatureHex: string } {
    return this.signDocument(payload);
  }

  /** Signs RFC8785_JCS of any export document with the checkpoint key (FR-7.7a.3). */
  signDocument(payload: unknown): { checkpointKeyId: string; signatureHex: string } {
    this.ensureKeyLoaded();
    const canonical = canonicalizeJson(payload);
    const sig = cryptoSign(null, Buffer.from(canonical, 'utf8'), this.privateKey!);
    return {
      checkpointKeyId: this.keyId,
      signatureHex: sig.toString('hex'),
    };
  }

  /** Verifies a 128-char hex Ed25519 signature over RFC8785_JCS(payload) (non-self-referential). */
  verifyReceipt(payload: CheckpointReceiptPayload, signatureHex: string, publicKeyHex?: string): boolean {
    if (!/^[0-9a-f]{128}$/i.test(signatureHex)) {
      return false;
    }
    const resolvedPubHex =
      publicKeyHex ||
      this.getPublicKeys().find((k) => k.checkpoint_key_id === payload.checkpoint_key_id)?.public_key_hex;
    if (!resolvedPubHex) {
      return false;
    }
    try {
      const pubKey = publicKeyFromRawHex(resolvedPubHex);
      const canonicalPayload: CheckpointReceiptPayload = {
        checkpoint_key_id: payload.checkpoint_key_id,
        organization_slug: payload.organization_slug,
        org_commitment: payload.org_commitment,
        tenant_seq_no: payload.tenant_seq_no,
        event_digest: payload.event_digest,
        tenant_row_hash: payload.tenant_row_hash,
        report_id: payload.report_id,
        report_seq_no: payload.report_seq_no,
        report_chain_hash: payload.report_chain_hash,
        timestamp_iso8601: payload.timestamp_iso8601,
      };
      const canonical = canonicalizeJson(canonicalPayload);
      return cryptoVerify(null, Buffer.from(canonical, 'utf8'), pubKey, Buffer.from(signatureHex, 'hex'));
    } catch {
      return false;
    }
  }
}
