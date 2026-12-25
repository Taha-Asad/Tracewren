import type * as OpenPgpModule from "openpgp";

async function loadOpenPgp(): Promise<typeof OpenPgpModule> {
  return import("openpgp");
}

const PRIVATE_KEY_BLOCK = /-----BEGIN PGP PRIVATE KEY BLOCK-----[\s\S]+?-----END PGP PRIVATE KEY BLOCK-----/;

/**
 * Accepts either the `.bbt-user-keys.json` file written at onboarding or a raw armored private key,
 * and returns the armored private key. The key stays in this tab; nothing here touches the network.
 */
export function extractArmoredPrivateKey(fileText: string): string {
  const trimmed = (fileText || "").trim();
  if (trimmed.startsWith("{")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error("The key file is not valid JSON.");
    }
    const armored = (parsed as { armored_private_key?: unknown })?.armored_private_key;
    if (typeof armored !== "string" || !PRIVATE_KEY_BLOCK.test(armored)) {
      throw new Error("The key file does not contain an armored private key.");
    }
    return armored.match(PRIVATE_KEY_BLOCK)![0];
  }
  const match = trimmed.match(PRIVATE_KEY_BLOCK);
  if (!match) {
    throw new Error("There is no private key in this. Use your .bbt-user-keys.json or .asc file.");
  }
  return match[0];
}

/**
 * Setup names the recovery key "<workspace> Master Recovery Key". The server refuses it as a personal key, so this only
 * saves the person a wasted passphrase and code; a key that cannot be read here is left for signing to report.
 */
export async function isRecoveryKey(armored: string): Promise<boolean> {
  try {
    const openpgp = await import("openpgp");
    const key = await openpgp.readPrivateKey({ armoredKey: armored });
    return key.getUserIDs().some((id) => id.includes("Master Recovery Key"));
  } catch {
    return false;
  }
}

/**
 * Cleartext-signs the manifest in the browser with the owner's Ed25519 key (SRS FR-2.2).
 * The passphrase and the unlocked key never leave this function.
 */
export async function signSecurityTxtManifest(params: {
  manifest: string;
  privateKeyArmored: string;
  passphrase: string;
}): Promise<{ signedManifest: string; signerFingerprint: string }> {
  const openpgp = await loadOpenPgp();
  let privateKey: OpenPgpModule.PrivateKey;
  try {
    privateKey = await openpgp.readPrivateKey({ armoredKey: params.privateKeyArmored });
  } catch {
    throw new Error("The private key could not be read.");
  }
  if (!privateKey.isDecrypted()) {
    try {
      privateKey = await openpgp.decryptKey({ privateKey, passphrase: params.passphrase });
    } catch {
      throw new Error("Wrong passphrase for this private key.");
    }
  }
  const message = await openpgp.createCleartextMessage({ text: params.manifest });
  const signedManifest = String(
    await openpgp.sign({ message, signingKeys: privateKey, format: "armored", config: { v6Keys: true } }),
  );
  return { signedManifest, signerFingerprint: privateKey.getFingerprint().toLowerCase() };
}

export interface BrowserVerificationResult {
  signatureValid: boolean;
  fingerprintMatches: boolean;
  computedFingerprint: string | null;
  canonicalMatches: boolean;
  notExpired: boolean;
  expiresAt: string | null;
  /** True only when every check passed. */
  trusted: boolean;
  error: string | null;
}

/**
 * Independent in-browser verification (SRS FR-2.3): recomputes the signer key's v6 fingerprint, checks it
 * equals the advertised one, verifies the cleartext signature, and checks the signed Canonical and Expires.
 * It trusts nothing the server says about validity.
 */
export async function verifySecurityTxtInBrowser(params: {
  signedManifest: string;
  signerPublicKeyArmor: string;
  advertisedFingerprint: string;
  expectedCanonicalUrl: string;
  now?: Date;
}): Promise<BrowserVerificationResult> {
  const result: BrowserVerificationResult = {
    signatureValid: false,
    fingerprintMatches: false,
    computedFingerprint: null,
    canonicalMatches: false,
    notExpired: false,
    expiresAt: null,
    trusted: false,
    error: null,
  };
  const openpgp = await loadOpenPgp();
  try {
    const key = await openpgp.readKey({ armoredKey: params.signerPublicKeyArmor });
    result.computedFingerprint = key.getFingerprint().toLowerCase();
    result.fingerprintMatches =
      /^[0-9a-f]{64}$/.test(result.computedFingerprint) &&
      result.computedFingerprint === params.advertisedFingerprint.toLowerCase();

    const message = await openpgp.readCleartextMessage({ cleartextMessage: params.signedManifest });
    const verification = await openpgp.verify({ message, verificationKeys: key, expectSigned: true });
    if (verification.signatures.length === 1) {
      await verification.signatures[0].verified;
      result.signatureValid = true;
    }

    const lines = String(verification.data).split("\n").map((l) => l.replace(/\r$/, ""));
    const canonical = lines.filter((l) => l.startsWith("Canonical: ")).map((l) => l.slice("Canonical: ".length));
    result.canonicalMatches = canonical.length === 1 && canonical[0] === params.expectedCanonicalUrl;
    const expires = lines.filter((l) => l.startsWith("Expires: ")).map((l) => l.slice("Expires: ".length));
    if (expires.length === 1 && !Number.isNaN(Date.parse(expires[0]))) {
      result.expiresAt = new Date(expires[0]).toISOString();
      result.notExpired = Date.parse(expires[0]) > (params.now ?? new Date()).getTime();
    }
  } catch (err: unknown) {
    result.signatureValid = false;
    result.error = err instanceof Error ? err.message : "Verification failed.";
  }
  result.trusted = result.signatureValid && result.fingerprintMatches && result.canonicalMatches && result.notExpired;
  return result;
}

/** Groups a 64-hex fingerprint into blocks of four for reading aloud or comparing by eye. */
export function formatFingerprint(fingerprint: string): string {
  return (fingerprint.toUpperCase().match(/.{1,4}/g) || []).join(" ");
}
