import type * as OpenPgpModule from "openpgp";

async function loadOpenPgp(): Promise<typeof OpenPgpModule> {
  return import("openpgp");
}

function getV6Config(openpgp: typeof OpenPgpModule): OpenPgpModule.PartialConfig {
  return {
    v6Keys: true,
    aeadProtect: true,
    s2kType: openpgp.enums.s2k.argon2,
    s2kArgon2Params: { passes: 3, parallelism: 4, memoryExponent: 16 },
    preferredCompressionAlgorithm: openpgp.enums.compression.uncompressed,
  };
}

/** A key opened earlier in this session is held unlocked in memory; OpenPGP.js refuses to unlock it twice. */
async function openPrivateKey(openpgp: typeof OpenPgpModule, params: { privateKeyArmored: string; passphrase: string }): Promise<OpenPgpModule.PrivateKey> {
  const key = await openpgp.readPrivateKey({ armoredKey: params.privateKeyArmored });
  return key.isDecrypted() ? key : openpgp.decryptKey({ privateKey: key, passphrase: params.passphrase });
}

export interface GeneratedV6Keypair {
  publicKeyArmored: string;
  privateKeyArmored: string;
  fingerprint: string;
  createdAt: string;
}

export interface GuestRecoveryPackage {
  version: 1;
  format: "openpgp-symenc-seipdv2";
  report_id: string;
  guest_actor_id: string;
  key_fingerprint: string;
  encrypted_recovery_bundle: string;
}

export interface GuestRecoveryBundleInner {
  report_id: string;
  guest_actor_id: string;
  access_token: string;
  armored_private_key: string;
}

/**
 * Generates an RFC 9580 v6 Curve25519 keypair in the browser with Argon2id S2K secret protection (FR-3.1, FR-3.2).
 */
export async function generateOpenPgpV6Keypair(params: {
  name: string;
  email: string;
  passphrase: string;
}): Promise<GeneratedV6Keypair> {
  if (!params.passphrase || params.passphrase.length < 8) {
    throw new Error("Passphrase must be at least 8 characters long.");
  }

  const openpgp = await loadOpenPgp();
  const v6Cfg = getV6Config(openpgp);
  const { privateKey, publicKey } = await openpgp.generateKey({
    type: "curve25519",
    userIDs: [{ name: params.name, email: params.email }],
    passphrase: params.passphrase,
    format: "armored",
    config: v6Cfg,
  });

  const parsedPublic = await openpgp.readKey({ armoredKey: publicKey });
  const fingerprint = parsedPublic.getFingerprint().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(fingerprint)) {
    throw new Error("Generated OpenPGP key did not produce a valid 64-hex RFC 9580 v6 SHA-256 fingerprint.");
  }

  return {
    publicKeyArmored: publicKey,
    privateKeyArmored: privateKey,
    fingerprint,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Executes a real in-browser cryptographic test-decryption challenge against the offline
 * Master Recovery Keypair (FR-3.6): encrypts a random 32-byte nonce to the public key,
 * unlocks the armored private key with the supplied passphrase, decrypts, verifies exact
 * byte equality, and zeroizes temporary buffers.
 */
export async function runRecoveryKeyDecryptionChallenge(params: {
  publicKeyArmored: string;
  privateKeyArmored: string;
  passphrase: string;
}): Promise<boolean> {
  const challengeBytes = new Uint8Array(32);
  let decryptedBytes: Uint8Array | null = null;
  try {
    const openpgp = await loadOpenPgp();
    const v6Cfg = getV6Config(openpgp);
    globalThis.crypto.getRandomValues(challengeBytes);
    const pubKey = await openpgp.readKey({ armoredKey: params.publicKeyArmored });
    const message = await openpgp.createMessage({ binary: challengeBytes });
    const encrypted = await openpgp.encrypt({
      message,
      encryptionKeys: pubKey,
      format: "binary",
      config: v6Cfg,
    });

    const unlockedPrivKey = await openPrivateKey(openpgp, params);

    const parsedMessage = await openpgp.readMessage({ binaryMessage: encrypted as Uint8Array });
    const result = await openpgp.decrypt({
      message: parsedMessage,
      decryptionKeys: unlockedPrivKey,
      format: "binary",
      config: v6Cfg,
    });

    decryptedBytes = result.data as Uint8Array;
    if (decryptedBytes.length !== challengeBytes.length) return false;
    let diff = 0;
    for (let i = 0; i < challengeBytes.length; i++) {
      diff |= challengeBytes[i] ^ decryptedBytes[i];
    }
    return diff === 0;
  } catch {
    return false;
  } finally {
    challengeBytes.fill(0);
    if (decryptedBytes) decryptedBytes.fill(0);
  }
}

/**
 * Encrypts a UTF-8 plaintext for all Class B recipients using RFC 9580 v6 PKESK + SEIPDv2 AEAD
 * without compression (FR-3.3a, FR-6.3), and computes the SHA-256 of the SEIPDv2 packet body.
 */
export async function encryptForRecipients(params: {
  plaintext: string;
  recipientPublicKeysArmored: string[];
}): Promise<{ armored: string; seipdv2BodySha256: string }> {
  if (params.recipientPublicKeysArmored.length === 0) {
    throw new Error("At least one recipient public key is required.");
  }
  const openpgp = await loadOpenPgp();
  const v6Cfg = getV6Config(openpgp);
  const encryptionKeys = await Promise.all(
    params.recipientPublicKeysArmored.map((armoredKey) => openpgp.readKey({ armoredKey })),
  );
  const message = await openpgp.createMessage({ text: params.plaintext });
  const armored = String(
    await openpgp.encrypt({
      message,
      encryptionKeys,
      format: "armored",
      config: v6Cfg,
    }),
  );

  const seipdv2BodySha256 = await computeSeipdv2BodySha256(armored);
  return { armored, seipdv2BodySha256 };
}

/**
 * In a browser OpenPGP.js reads armor as a stream, so a packet body arrives as a ReadableStream although
 * its type says Uint8Array. Copying that object gives zero bytes without an error, so it is read instead.
 */
export async function packetBytes(written: Uint8Array | ReadableStream<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  if (ArrayBuffer.isView(written)) return new Uint8Array(written);
  const reader = written.getReader();
  const chunks: Uint8Array[] = [];
  for (let next = await reader.read(); !next.done; next = await reader.read()) chunks.push(next.value);
  const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  chunks.reduce((at, c) => { bytes.set(c, at); return at + c.length; }, 0);
  return bytes;
}

/**
 * Computes SHA-256 over the SEIPDv2 (Tag 18, v2) packet body bytes of an armored OpenPGP message.
 */
export async function computeSeipdv2BodySha256(armoredMessage: string): Promise<string> {
  const openpgp = await loadOpenPgp();
  const parsed = await openpgp.readMessage({ armoredMessage });
  const seipdPacket = parsed.packets.find(
    (p) => (p.constructor as { tag?: number }).tag === openpgp.enums.packet.symEncryptedIntegrityProtectedData,
  );
  if (!seipdPacket) {
    throw new Error("Encrypted message does not contain a SEIPDv2 packet.");
  }
  const bodyBytes = await packetBytes(seipdPacket.write());
  if (bodyBytes.length === 0) throw new Error("The sealed message could not be read back.");
  const hashBuf = await globalThis.crypto.subtle.digest("SHA-256", bodyBytes);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Decrypts `encryptedGuestCredentialsArmored` returned by POST /api/reports/submit in memory (FR-1.6b).
 */
export async function decryptGuestCredentialsArmored(params: {
  armoredCredentials: string;
  privateKeyArmored: string;
  passphrase: string;
}): Promise<{ report_id: string; guest_actor_id: string; access_token: string }> {
  const openpgp = await loadOpenPgp();
  const decryptionKeys = await openPrivateKey(openpgp, params);
  const message = await openpgp.readMessage({ armoredMessage: params.armoredCredentials });
  const { data } = await openpgp.decrypt({ message, decryptionKeys, format: "utf8" });
  return JSON.parse(String(data));
}

/**
 * Builds an RFC 9580 OpenPGP v6 password-encrypted `.bbt-recovery.json` Guest Recovery Package (FR-1.6c).
 */
export async function createGuestRecoveryPackage(params: {
  reportId: string;
  guestActorId: string;
  keyFingerprint: string;
  accessToken: string;
  privateKeyArmored: string;
  passphrase: string;
}): Promise<GuestRecoveryPackage> {
  const openpgp = await loadOpenPgp();
  const v6Cfg = getV6Config(openpgp);
  const inner: GuestRecoveryBundleInner = {
    report_id: params.reportId,
    guest_actor_id: params.guestActorId,
    access_token: params.accessToken,
    armored_private_key: params.privateKeyArmored,
  };
  const message = await openpgp.createMessage({ text: JSON.stringify(inner) });
  const encryptedBundle = String(
    await openpgp.encrypt({
      message,
      passwords: [params.passphrase],
      format: "armored",
      config: v6Cfg,
    }),
  );
  return {
    version: 1,
    format: "openpgp-symenc-seipdv2",
    report_id: params.reportId,
    guest_actor_id: params.guestActorId,
    key_fingerprint: params.keyFingerprint,
    encrypted_recovery_bundle: encryptedBundle,
  };
}

/**
 * Decrypts a `.bbt-recovery.json` Guest Recovery Package strictly in local browser memory (FR-1.6e).
 */
export async function decryptGuestRecoveryPackage(
  pkg: GuestRecoveryPackage,
  passphrase: string,
): Promise<GuestRecoveryBundleInner> {
  const openpgp = await loadOpenPgp();
  const message = await openpgp.readMessage({ armoredMessage: pkg.encrypted_recovery_bundle });
  const { data } = await openpgp.decrypt({
    message,
    passwords: [passphrase],
    format: "utf8",
  });
  const inner = JSON.parse(String(data)) as GuestRecoveryBundleInner;
  if (inner.report_id !== pkg.report_id || inner.guest_actor_id !== pkg.guest_actor_id) {
    throw new Error("Recovery package inner metadata does not match outer report/actor binding.");
  }
  return inner;
}

/**
 * Splits a multi-key program keyring (`/api/v1/programs/:slug/pgp-key.asc`) into individual
 * ASCII-armored OpenPGP public key blocks and parses `recipient_set_version` if present.
 */
export function parseProgramKeyringArmor(keyringText: string): {
  publicKeys: string[];
  recipientSetVersion: number | null;
} {
  const versionMatch = keyringText.match(/recipient_set_version=(\d+)/);
  const recipientSetVersion = versionMatch ? parseInt(versionMatch[1], 10) : null;
  const blocks =
    keyringText.match(/-----BEGIN PGP PUBLIC KEY BLOCK-----[\s\S]*?-----END PGP PUBLIC KEY BLOCK-----/g) ?? [];
  return { publicKeys: blocks, recipientSetVersion };
}

/** Returns true if the given string is an ASCII-armored OpenPGP encrypted message. */
export function isArmoredPgpMessage(value: string | null | undefined): boolean {
  if (!value) return false;
  return value.trim().startsWith("-----BEGIN PGP MESSAGE-----");
}

/**
 * Decrypts an ASCII-armored OpenPGP v6 message strictly in browser memory (FR-5.1).
 * Never sends the private key or passphrase over the network.
 */
export async function decryptArmoredOpenPgpText(params: {
  armoredMessage: string;
  privateKeyArmored: string;
  passphrase: string;
}): Promise<string> {
  const openpgp = await loadOpenPgp();
  const decryptionKeys = await openPrivateKey(openpgp, params);
  const message = await openpgp.readMessage({ armoredMessage: params.armoredMessage });
  const { data } = await openpgp.decrypt({
    message,
    decryptionKeys,
    format: "utf8",
  });
  return String(data);
}

/**
 * Opens a passphrase-protected private key once, so a session can read many messages without repeating the
 * Argon2id work. The result is an unlocked key: keep it in memory only, never in storage, a log or a request.
 */
export async function unlockPrivateKeyArmored(params: { privateKeyArmored: string; passphrase: string }): Promise<{ fingerprint: string; unlockedArmored: string }> {
  const openpgp = await loadOpenPgp();
  const key = await openPrivateKey(openpgp, params);
  return { fingerprint: key.getFingerprint().toLowerCase(), unlockedArmored: key.armor() };
}

/**
 * FR-6.3 Read-Side Integrity Verification:
 * Decrypts a `CONFIG_INFRASTRUCTURE` remediation artifact in browser memory and verifies
 * `sha256(decryptedPlaintext) === expectedConfigHash` before returning the plaintext.
 * Fails closed on any hash mismatch (prevents undetected config-hash substitution).
 */
export async function decryptAndVerifyConfigSnapshot(params: {
  armoredCiphertext: string;
  expectedConfigHash: string;
  privateKeyArmored: string;
  passphrase: string;
}): Promise<{ plaintext: string; verifiedSha256: string }> {
  const expected = (params.expectedConfigHash || "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expected)) {
    throw new Error("Expected configuration snapshot SHA-256 hash is malformed.");
  }
  const plaintext = await decryptArmoredOpenPgpText({
    armoredMessage: params.armoredCiphertext,
    privateKeyArmored: params.privateKeyArmored,
    passphrase: params.passphrase,
  });
  const actual = await computeUtf8Sha256Hex(plaintext);
  if (actual !== expected) {
    throw new Error(
      `Configuration snapshot integrity check failed (FR-6.3): expected SHA-256 ${expected}, computed ${actual}.`,
    );
  }
  return { plaintext, verifiedSha256: actual };
}

/** Computes lowercase hex SHA-256 over a UTF-8 string using WebCrypto. */
export async function computeUtf8Sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export type GuestMutationAction =
  | "POST_COMMENT"
  | "WITHDRAW_REPORT"
  | "VERIFIED_RESEARCHER"
  | "RETEST_FAILED"
  | "REQUEST_CREDIT"
  | "RESERVE_ATTACHMENT"
  | "COMMIT_ATTACHMENT"
  | "ROTATE_GUEST_TOKEN";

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

/**
 * Produces the canonical RFC 8785 JCS JSON string matching the backend verifier (`FR-1.6f`).
 */
export function buildCanonicalGuestPopMessage(input: GuestPopPayloadInput): string {
  // Keys are emitted in exact UTF-16 lexicographical order per RFC 8785 JCS.
  return JSON.stringify({
    action: input.action,
    expires_at: input.expiresAt,
    issued_at: input.issuedAt,
    nonce: input.nonce.toLowerCase(),
    payload_sha256: input.payloadSha256.toLowerCase(),
    protocol: "bbt-guest-pop-v1",
    remediation_record_id: input.remediationRecordId ?? null,
    report_id: input.reportId,
    state_version: input.stateVersion,
  });
}

/**
 * Generates a 128-bit (32 hex char) random nonce using WebCrypto CSPRNG.
 */
export function generateGuestNonceHex(): string {
  const buf = new Uint8Array(16);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Signs a canonical Guest Proof-of-Possession payload with the guest's RFC 9580 v6
 * Ed25519 private key in browser memory and returns the detached ASCII-armored signature
 * suitable for the `X-Guest-Signature` header (`FR-1.6e–f`).
 */
export async function signGuestPopPayload(params: {
  privateKeyArmored: string;
  passphrase: string;
  payload: GuestPopPayloadInput;
}): Promise<{ canonicalPayload: string; detachedSignatureArmor: string }> {
  const openpgp = await loadOpenPgp();
  const v6Cfg = getV6Config(openpgp);
  const signingKeys = await openPrivateKey(openpgp, params);

  const canonicalPayload = buildCanonicalGuestPopMessage(params.payload);
  const message = await openpgp.createMessage({ text: canonicalPayload });
  const detachedSignatureArmor = String(
    await openpgp.sign({
      message,
      signingKeys,
      detached: true,
      format: "armored",
      config: v6Cfg,
    }),
  );

  return { canonicalPayload, detachedSignatureArmor };
}

/**
 * FR-3.7 / FR-3.8: Decrypts an armored OpenPGP v6 message in browser memory and immediately
 * re-encrypts it for an updated recipient public key set (e.g., after defender offboarding
 * or recovery key rotation).
 */
export async function rewrapArmoredOpenPgpText(params: {
  armoredMessage: string;
  privateKeyArmored: string;
  passphrase: string;
  newRecipientPublicKeysArmored: string[];
}): Promise<{ armored: string; seipdv2BodySha256: string }> {
  const plaintext = await decryptArmoredOpenPgpText({
    armoredMessage: params.armoredMessage,
    privateKeyArmored: params.privateKeyArmored,
    passphrase: params.passphrase,
  });
  return encryptForRecipients({
    plaintext,
    recipientPublicKeysArmored: params.newRecipientPublicKeysArmored,
  });
}

/** File keys are AES-256 and wrapped as v6 packets, which name no cipher: the sealed file itself does. */
const FILE_CIPHER = "aes256" as const;
function isFileKey(key: { data: Uint8Array; algorithm: string | null } | undefined): key is { data: Uint8Array; algorithm: typeof FILE_CIPHER | null } {
  return key?.data.byteLength === 32 && (!key.algorithm || key.algorithm === FILE_CIPHER);
}

/** Encodes filename and MIME metadata inside the OpenPGP literal data bytes. */
function encodeAttachmentLiteral(bytes: Uint8Array, fileName: string, mimeType: string): Uint8Array {
  const metadata = new TextEncoder().encode(JSON.stringify({ format: "bbt-attachment-v1", fileName, mimeType }));
  if (metadata.byteLength > 65535) throw new Error("Attachment metadata is too large.");
  const output = new Uint8Array(4 + metadata.byteLength + bytes.byteLength);
  new DataView(output.buffer).setUint32(0, metadata.byteLength, false);
  output.set(metadata, 4);
  output.set(bytes, 4 + metadata.byteLength);
  return output;
}

/**
 * Encrypts the file as a standard OpenPGP v6 binary message with a random AES-256 `K_file` and
 * wraps that same session key to every supplied recipient using OpenPGP PKESK packets.
 */
export async function encryptBinaryForRecipients(params: {
  bytes: Uint8Array;
  fileName?: string;
  mimeType?: string;
  recipientPublicKeysArmored: string[];
}): Promise<{
  ciphertextBytes: Uint8Array;
  ciphertextSha256: string;
  encryptedFileKeyPacket: string;
}> {
  if (params.recipientPublicKeysArmored.length === 0) {
    throw new Error("At least one recipient public key is required.");
  }
  const openpgp = await loadOpenPgp();
  const config = getV6Config(openpgp);
  const encryptionKeys = await Promise.all(
    params.recipientPublicKeysArmored.map((armoredKey) => openpgp.readKey({ armoredKey })),
  );
  const sessionKey = await openpgp.generateSessionKey({ encryptionKeys, config });
  if (sessionKey.algorithm !== "aes256" || sessionKey.data.byteLength !== 32) {
    sessionKey.data.fill(0);
    throw new Error("OpenPGP did not generate a 256-bit AES attachment session key.");
  }

  const fileName = params.fileName?.trim() || "attachment.bin";
  const mimeType = params.mimeType?.trim() || "application/octet-stream";
  const literalBytes = encodeAttachmentLiteral(params.bytes, fileName, mimeType);
  const literalMessage = await openpgp.createMessage({ binary: literalBytes, filename: fileName });
  const encrypted = await openpgp.encrypt({
    message: literalMessage,
    encryptionKeys,
    sessionKey,
    format: "binary",
    config,
  });
  const ciphertextBytes = new Uint8Array(encrypted as Uint8Array);

  const hashBuf = await globalThis.crypto.subtle.digest("SHA-256", ciphertextBytes);
  const ciphertextSha256 = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const encryptedFileKeyPacket = await openpgp.encryptSessionKey({
    data: sessionKey.data,
    algorithm: sessionKey.algorithm,
    // Without this OpenPGP.js writes the older v3 packet, which the server refuses (FR-3.5b).
    aeadAlgorithm: sessionKey.aeadAlgorithm ?? "ocb",
    encryptionKeys,
    format: "armored",
    config,
  });
  sessionKey.data.fill(0);
  literalBytes.fill(0);

  return {
    ciphertextBytes,
    ciphertextSha256,
    encryptedFileKeyPacket,
  };
}

/**
 * Unwraps `K_file`, verifies the stored ciphertext SHA-256, then decrypts the SEIPDv2 binary
 * message and extracts its filename/MIME metadata from the literal payload.
 */
export async function decryptBinaryAttachment(params: {
  ciphertextBytes: Uint8Array;
  ciphertextSha256: string;
  encryptedFileKeyPacket: string;
  privateKeyArmored: string;
  passphrase: string;
}): Promise<{ bytes: Uint8Array; fileName: string; mimeType: string }> {
  const hashBuf = await globalThis.crypto.subtle.digest("SHA-256", new Uint8Array(params.ciphertextBytes));
  const actualSha = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (actualSha !== params.ciphertextSha256.toLowerCase()) {
    throw new Error("Attachment ciphertext SHA-256 integrity verification failed.");
  }
  const openpgp = await loadOpenPgp();
  const encryptedKeyMessage = await openpgp.readMessage({ armoredMessage: params.encryptedFileKeyPacket });
  const decryptionKey = await openPrivateKey(openpgp, params);
  const [sessionKey] = await openpgp.decryptSessionKeys({
    message: encryptedKeyMessage,
    decryptionKeys: decryptionKey,
    config: getV6Config(openpgp),
  });
  if (!isFileKey(sessionKey)) {
    throw new Error("Could not unwrap the OpenPGP file session key.");
  }
  try {
    const fileMessage = await openpgp.readMessage({ binaryMessage: params.ciphertextBytes });
    const result = await openpgp.decrypt({
      message: fileMessage,
      sessionKeys: [{ data: sessionKey.data, algorithm: FILE_CIPHER }],
      format: "binary",
      config: getV6Config(openpgp),
    });
    const packed = result.data as Uint8Array;
    if (packed.byteLength < 4) throw new Error("Encrypted attachment metadata is truncated.");
    const headerLength = new DataView(packed.buffer, packed.byteOffset, packed.byteLength).getUint32(0, false);
    if (headerLength > packed.byteLength - 4) throw new Error("Encrypted attachment metadata is invalid.");
    const metadata = JSON.parse(new TextDecoder().decode(packed.subarray(4, 4 + headerLength))) as {
      format: string;
      fileName: string;
      mimeType: string;
    };
    if (metadata.format !== "bbt-attachment-v1" || !metadata.fileName || !metadata.mimeType) {
      throw new Error("Unsupported encrypted attachment metadata.");
    }
    return { bytes: new Uint8Array(packed.subarray(4 + headerLength)), fileName: metadata.fileName, mimeType: metadata.mimeType };
  } finally {
    sessionKey.data.fill(0);
  }
}

/**
 * FR-3.8b: unlocks the defender's private key once (Argon2id runs once, not per object) and returns
 * helpers that re-encrypt report ciphertexts and attachment session-key packets for a new recipient set.
 * Plaintext and session keys exist only in this browser's memory for the duration of each call.
 */
export async function createReportRewrapper(params: { privateKeyArmored: string; passphrase: string }): Promise<{
  rewrapText: (armoredMessage: string, recipientPublicKeysArmored: string[]) => Promise<{ armored: string; seipdv2BodySha256: string }>;
  rewrapSessionKeyPacket: (armoredPacket: string, recipientPublicKeysArmored: string[]) => Promise<string>;
}> {
  const openpgp = await loadOpenPgp();
  const config = getV6Config(openpgp);
  const decryptionKeys = await openPrivateKey(openpgp, params);
  const readKeys = (armored: string[]) => Promise.all(armored.map((armoredKey) => openpgp.readKey({ armoredKey })));

  return {
    async rewrapText(armoredMessage, recipientPublicKeysArmored) {
      if (recipientPublicKeysArmored.length === 0) throw new Error("At least one recipient public key is required.");
      const message = await openpgp.readMessage({ armoredMessage });
      const { data } = await openpgp.decrypt({ message, decryptionKeys, format: "utf8" });
      const armored = String(
        await openpgp.encrypt({
          message: await openpgp.createMessage({ text: String(data) }),
          encryptionKeys: await readKeys(recipientPublicKeysArmored),
          format: "armored",
          config,
        }),
      );
      return { armored, seipdv2BodySha256: await computeSeipdv2BodySha256(armored) };
    },
    async rewrapSessionKeyPacket(armoredPacket, recipientPublicKeysArmored) {
      if (recipientPublicKeysArmored.length === 0) throw new Error("At least one recipient public key is required.");
      const message = await openpgp.readMessage({ armoredMessage: armoredPacket });
      const [sessionKey] = await openpgp.decryptSessionKeys({ message, decryptionKeys });
      if (!isFileKey(sessionKey)) throw new Error("This key cannot open the attachment's file key.");
      try {
        return String(
          await openpgp.encryptSessionKey({
            data: sessionKey.data,
            algorithm: FILE_CIPHER,
            aeadAlgorithm: "ocb",
            encryptionKeys: await readKeys(recipientPublicKeysArmored),
            format: "armored",
            config,
          }),
        );
      } finally {
        sessionKey.data.fill(0);
      }
    },
  };
}

/** An armored signature has line breaks, which HTTP headers cannot carry, so it travels as one line of base64. */
export function signatureHeader(armored: string): string {
  return btoa(armored);
}
