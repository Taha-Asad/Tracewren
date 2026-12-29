// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import * as openpgp from "openpgp";
import {
  extractArmoredPrivateKey,
  formatFingerprint,
  isRecoveryKey,
  signSecurityTxtManifest,
  verifySecurityTxtInBrowser,
} from "./security-txt";

const CANONICAL = "https://bbt.example/api/v1/programs/acme/security.txt";
const DAY = 24 * 60 * 60 * 1000;

function manifest(expires: Date, canonical = CANONICAL): string {
  return [
    "Contact: https://bbt.example/programs/acme",
    `Expires: ${expires.toISOString()}`,
    "Encryption: https://bbt.example/api/v1/programs/acme/pgp-key.asc",
    "Policy: https://bbt.example/programs/acme",
    "Acknowledgments: https://bbt.example/programs/acme#acknowledgments",
    "Preferred-Languages: en",
    `Canonical: ${canonical}`,
    "",
  ].join("\n");
}

let privateKeyArmored: string;
let publicKeyArmor: string;
let fingerprint: string;
let otherPublicKeyArmor: string;

beforeAll(async () => {
  const kp = await openpgp.generateKey({
    type: "curve25519",
    userIDs: [{ name: "Owner" }],
    passphrase: "owner-passphrase",
    format: "armored",
    config: { v6Keys: true },
  });
  privateKeyArmored = kp.privateKey;
  publicKeyArmor = kp.publicKey;
  fingerprint = (await openpgp.readKey({ armoredKey: kp.publicKey })).getFingerprint();
  const other = await openpgp.generateKey({ type: "curve25519", userIDs: [{ name: "Other" }], format: "armored", config: { v6Keys: true } });
  otherPublicKeyArmor = other.publicKey;
});

describe("extractArmoredPrivateKey", () => {
  it("reads the onboarding .bbt-user-keys.json file", () => {
    const file = JSON.stringify({ version: 1, armored_private_key: privateKeyArmored, armored_public_key: publicKeyArmor });
    expect(extractArmoredPrivateKey(file)).toBe(privateKeyArmored.trim());
  });

  it("reads a raw armored key and rejects anything else", () => {
    expect(extractArmoredPrivateKey(`\n${privateKeyArmored}\n`)).toBe(privateKeyArmored.trim());
    expect(() => extractArmoredPrivateKey("{not json")).toThrow(/valid JSON/);
    expect(() => extractArmoredPrivateKey(JSON.stringify({ armored_public_key: publicKeyArmor }))).toThrow();
    expect(() => extractArmoredPrivateKey(publicKeyArmor)).toThrow();
  });
});

describe("signSecurityTxtManifest + verifySecurityTxtInBrowser (FR-2.2/2.3)", () => {
  it("produces a cleartext signature that verifies and matches the advertised fingerprint", async () => {
    const text = manifest(new Date(Date.now() + 200 * DAY));
    const { signedManifest, signerFingerprint } = await signSecurityTxtManifest({ manifest: text, privateKeyArmored, passphrase: "owner-passphrase" });
    expect(signedManifest.startsWith("-----BEGIN PGP SIGNED MESSAGE-----")).toBe(true);
    expect(signedManifest).not.toContain("PRIVATE KEY");
    expect(signerFingerprint).toBe(fingerprint);

    const result = await verifySecurityTxtInBrowser({
      signedManifest, signerPublicKeyArmor: publicKeyArmor, advertisedFingerprint: fingerprint, expectedCanonicalUrl: CANONICAL,
    });
    expect(result).toMatchObject({ trusted: true, signatureValid: true, fingerprintMatches: true, canonicalMatches: true, notExpired: true });
  });

  it("rejects a wrong passphrase", async () => {
    await expect(
      signSecurityTxtManifest({ manifest: manifest(new Date(Date.now() + DAY)), privateKeyArmored, passphrase: "wrong" }),
    ).rejects.toThrow(/Wrong passphrase/);
  });

  it("fails when the served text was altered", async () => {
    const { signedManifest } = await signSecurityTxtManifest({ manifest: manifest(new Date(Date.now() + 200 * DAY)), privateKeyArmored, passphrase: "owner-passphrase" });
    const tampered = signedManifest.replace("Contact: https://bbt.example/programs/acme", "Contact: https://evil.test/acme");
    const result = await verifySecurityTxtInBrowser({
      signedManifest: tampered, signerPublicKeyArmor: publicKeyArmor, advertisedFingerprint: fingerprint, expectedCanonicalUrl: CANONICAL,
    });
    expect(result.signatureValid).toBe(false);
    expect(result.trusted).toBe(false);
  });

  it("fails when the key does not match the advertised fingerprint (key swapped by a compromised server)", async () => {
    const { signedManifest } = await signSecurityTxtManifest({ manifest: manifest(new Date(Date.now() + 200 * DAY)), privateKeyArmored, passphrase: "owner-passphrase" });
    const swapped = await verifySecurityTxtInBrowser({
      signedManifest, signerPublicKeyArmor: otherPublicKeyArmor, advertisedFingerprint: fingerprint, expectedCanonicalUrl: CANONICAL,
    });
    expect(swapped.fingerprintMatches).toBe(false);
    expect(swapped.trusted).toBe(false);
    const wrongAdvert = await verifySecurityTxtInBrowser({
      signedManifest, signerPublicKeyArmor: publicKeyArmor, advertisedFingerprint: "0".repeat(64), expectedCanonicalUrl: CANONICAL,
    });
    expect(wrongAdvert.fingerprintMatches).toBe(false);
    expect(wrongAdvert.trusted).toBe(false);
  });

  it("fails for a manifest signed for another location, or one that has expired", async () => {
    const other = await signSecurityTxtManifest({
      manifest: manifest(new Date(Date.now() + 200 * DAY), "https://bbt.example/api/v1/programs/other/security.txt"),
      privateKeyArmored, passphrase: "owner-passphrase",
    });
    const moved = await verifySecurityTxtInBrowser({
      signedManifest: other.signedManifest, signerPublicKeyArmor: publicKeyArmor, advertisedFingerprint: fingerprint, expectedCanonicalUrl: CANONICAL,
    });
    expect(moved.canonicalMatches).toBe(false);
    expect(moved.trusted).toBe(false);

    const shortLived = await signSecurityTxtManifest({ manifest: manifest(new Date(Date.now() + DAY)), privateKeyArmored, passphrase: "owner-passphrase" });
    const later = await verifySecurityTxtInBrowser({
      signedManifest: shortLived.signedManifest, signerPublicKeyArmor: publicKeyArmor, advertisedFingerprint: fingerprint,
      expectedCanonicalUrl: CANONICAL, now: new Date(Date.now() + 2 * DAY),
    });
    expect(later.notExpired).toBe(false);
    expect(later.trusted).toBe(false);
  });

  it("formats fingerprints in readable groups of four", () => {
    expect(formatFingerprint("abcd1234ef")).toBe("ABCD 1234 EF");
  });
});

describe("isRecoveryKey", () => {
  it("knows the workspace's recovery key by the name setup gives it", async () => {
    const recovery = await openpgp.generateKey({ type: "curve25519", userIDs: [{ name: "Acme Master Recovery Key", email: "recovery@acme.test" }], format: "armored", config: { v6Keys: true } });
    expect(await isRecoveryKey(recovery.privateKey)).toBe(true);
    expect(await isRecoveryKey(privateKeyArmored)).toBe(false);
    expect(await isRecoveryKey("not a key")).toBe(false);
  });
});
