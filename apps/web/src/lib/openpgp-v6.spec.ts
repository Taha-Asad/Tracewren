// @vitest-environment node
import { describe, it, expect } from "vitest";
import * as openpgp from "openpgp";
import {
  computeUtf8Sha256Hex,
  createReportRewrapper,
  createGuestRecoveryPackage,
  decryptAndVerifyConfigSnapshot,
  decryptArmoredOpenPgpText,
  decryptBinaryAttachment,
  decryptGuestCredentialsArmored,
  decryptGuestRecoveryPackage,
  encryptBinaryForRecipients,
  encryptForRecipients,
  generateGuestNonceHex,
  generateOpenPgpV6Keypair,
  packetBytes,
  rewrapArmoredOpenPgpText,
  runRecoveryKeyDecryptionChallenge,
  signGuestPopPayload,
} from "./openpgp-v6";

describe("Browser RFC 9580 OpenPGP v6 Pipeline (FR-3.1, FR-3.2, FR-3.6, FR-1.6c)", () => {
  it("wraps a file key as v6 packets that name the recipient, also after re-sealing, and still opens the file", async () => {
    const [a, b] = await Promise.all(["a", "b"].map((name) => generateOpenPgpV6Keypair({ name, email: `${name}@example.test`, passphrase: "long enough phrase" })));
    const file = await encryptBinaryForRecipients({ bytes: new Uint8Array([7, 8, 9]), fileName: "x.txt", recipientPublicKeysArmored: [a.publicKeyArmored] });
    const again = await (await createReportRewrapper({ privateKeyArmored: a.privateKeyArmored, passphrase: "long enough phrase" })).rewrapSessionKeyPacket(file.encryptedFileKeyPacket, [a.publicKeyArmored, b.publicKeyArmored]);
    for (const [armor, count] of [[file.encryptedFileKeyPacket, 1], [again, 2]] as const) {
      const packets = (await openpgp.readMessage({ armoredMessage: armor })).packets.map((p) => p.write() as Uint8Array);
      expect(packets).toHaveLength(count);
      for (const bytes of packets) expect([...bytes.subarray(0, 3)]).toEqual([6, 33, 6]); // v6, a 33-byte recipient, a v6 key
    }
    const opened = await decryptBinaryAttachment({ ciphertextBytes: file.ciphertextBytes, ciphertextSha256: file.ciphertextSha256, encryptedFileKeyPacket: again, privateKeyArmored: b.privateKeyArmored, passphrase: "long enough phrase" });
    expect([...opened.bytes]).toEqual([7, 8, 9]);
  }, 60_000);

  it("reads a packet body that arrives as a stream, as it does in every browser", async () => {
    const stream = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array([1, 2])); c.enqueue(new Uint8Array([3])); c.close(); } });
    expect([...(await packetBytes(stream))]).toEqual([1, 2, 3]);
    expect([...(await packetBytes(new Uint8Array([4, 5])))]).toEqual([4, 5]);
  });

  it(
    "generates RFC 9580 v6 Curve25519 keypair with Argon2id S2K (0x04, memoryExponent=16) and passes recovery decryption challenge",
    async () => {
      const kp = await generateOpenPgpV6Keypair({
        name: "Taha Owner",
        email: "owner@acme.com",
        passphrase: "correct-horse-battery-staple",
      });

      expect(kp.publicKeyArmored).toContain("-----BEGIN PGP PUBLIC KEY BLOCK-----");
      expect(kp.privateKeyArmored).toContain("-----BEGIN PGP PRIVATE KEY BLOCK-----");
      expect(kp.fingerprint).toMatch(/^[0-9a-f]{64}$/);

      // TC-CRYPTO-02 (FR-3.2): verify serialized secret-key S2K bytes carry 0x04 (Argon2id) + passes=3 + p=4 + memoryExponent=16
      const privKey = await openpgp.readPrivateKey({ armoredKey: kp.privateKeyArmored });
      const keyPacket = privKey.keyPacket as any;
      expect(keyPacket.version).toBe(6);
      expect(keyPacket.s2k?.type).toBe("argon2");
      const s2kBytes: Uint8Array = keyPacket.s2k.write();
      expect(s2kBytes[0]).toBe(0x04); // Argon2 S2K specifier
      expect(s2kBytes[17]).toBe(3);   // passes = 3
      expect(s2kBytes[18]).toBe(4);   // parallelism = 4
      expect(s2kBytes[19]).toBe(16);  // memoryExponent = 16 (64 MiB)

      // FR-3.6: Real cryptographic recovery key test-decryption challenge
      const passOk = await runRecoveryKeyDecryptionChallenge({
        publicKeyArmored: kp.publicKeyArmored,
        privateKeyArmored: kp.privateKeyArmored,
        passphrase: "correct-horse-battery-staple",
      });
      expect(passOk).toBe(true);

      const passBad = await runRecoveryKeyDecryptionChallenge({
        publicKeyArmored: kp.publicKeyArmored,
        privateKeyArmored: kp.privateKeyArmored,
        passphrase: "wrong-passphrase-1234",
      });
      expect(passBad).toBe(false);

      // FR-3.3a & FR-1.6b: Multi-recipient encryption + SEIPDv2 SHA-256 + guest credentials round-trip
      const { armored, seipdv2BodySha256 } = await encryptForRecipients({
        plaintext: JSON.stringify({
          report_id: "11111111-1111-4111-8111-111111111111",
          guest_actor_id: "22222222-2222-4222-8222-222222222222",
          access_token: "a".repeat(64),
        }),
        recipientPublicKeysArmored: [kp.publicKeyArmored],
      });
      expect(armored).toContain("-----BEGIN PGP MESSAGE-----");
      expect(seipdv2BodySha256).toMatch(/^[0-9a-f]{64}$/);

      const creds = await decryptGuestCredentialsArmored({
        armoredCredentials: armored,
        privateKeyArmored: kp.privateKeyArmored,
        passphrase: "correct-horse-battery-staple",
      });
      expect(creds.access_token).toBe("a".repeat(64));

      // FR-1.6c & FR-1.6e: Password-encrypted .bbt-recovery.json round-trip & tamper rejection
      const pkg = await createGuestRecoveryPackage({
        reportId: "11111111-1111-4111-8111-111111111111",
        guestActorId: "22222222-2222-4222-8222-222222222222",
        keyFingerprint: kp.fingerprint,
        accessToken: "a".repeat(64),
        privateKeyArmored: kp.privateKeyArmored,
        passphrase: "guest-recovery-passphrase",
      });
      expect(pkg.format).toBe("openpgp-symenc-seipdv2");
      expect(pkg.encrypted_recovery_bundle).not.toContain("a".repeat(64));

      const restored = await decryptGuestRecoveryPackage(pkg, "guest-recovery-passphrase");
      expect(restored.access_token).toBe("a".repeat(64));
      await expect(decryptGuestRecoveryPackage(pkg, "wrong-pass")).rejects.toThrow();
      await expect(
        decryptGuestRecoveryPackage({ ...pkg, report_id: "99999999-9999-4999-8999-999999999999" }, "guest-recovery-passphrase"),
      ).rejects.toThrow(/inner metadata/i);

      // FR-5.1: decryptArmoredOpenPgpText round-trip
      const decryptedPlaintext = await decryptArmoredOpenPgpText({
        armoredMessage: armored,
        privateKeyArmored: kp.privateKeyArmored,
        passphrase: "correct-horse-battery-staple",
      });
      expect(JSON.parse(decryptedPlaintext).access_token).toBe("a".repeat(64));

      // FR-1.6f: signGuestPopPayload detached Ed25519 signature verifies against public key
      const nonce = generateGuestNonceHex();
      expect(nonce).toMatch(/^[0-9a-f]{32}$/);
      const now = new Date();
      const { canonicalPayload, detachedSignatureArmor } = await signGuestPopPayload({
        privateKeyArmored: kp.privateKeyArmored,
        passphrase: "correct-horse-battery-staple",
        payload: {
          reportId: "11111111-1111-4111-8111-111111111111",
          stateVersion: 1,
          action: "POST_COMMENT",
          remediationRecordId: null,
          payloadSha256: "b".repeat(64),
          nonce,
          issuedAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + 60_000).toISOString(),
        },
      });
      expect(detachedSignatureArmor).toContain("-----BEGIN PGP SIGNATURE-----");
      const verifyResult = await openpgp.verify({
        message: await openpgp.createMessage({ text: canonicalPayload }),
        signature: await openpgp.readSignature({ armoredSignature: detachedSignatureArmor }),
        verificationKeys: await openpgp.readKey({ armoredKey: kp.publicKeyArmored }),
      });
      await expect(verifyResult.signatures[0].verified).resolves.toBe(true);

      // FR-3.7/3.8: rewrapArmoredOpenPgpText re-encrypts to a new keypair so the old key can no longer decrypt
      const kp2 = await generateOpenPgpV6Keypair({
        name: "Rotated Recovery",
        email: "recovery2@acme.com",
        passphrase: "rotated-passphrase-1234",
      });
      const rewrapped = await rewrapArmoredOpenPgpText({
        armoredMessage: armored,
        privateKeyArmored: kp.privateKeyArmored,
        passphrase: "correct-horse-battery-staple",
        newRecipientPublicKeysArmored: [kp2.publicKeyArmored],
      });
      const decryptedByNew = await decryptArmoredOpenPgpText({
        armoredMessage: rewrapped.armored,
        privateKeyArmored: kp2.privateKeyArmored,
        passphrase: "rotated-passphrase-1234",
      });
      expect(JSON.parse(decryptedByNew).access_token).toBe("a".repeat(64));
      await expect(
        decryptArmoredOpenPgpText({
          armoredMessage: rewrapped.armored,
          privateKeyArmored: kp.privateKeyArmored,
          passphrase: "correct-horse-battery-staple",
        }),
      ).rejects.toThrow();

      // FR-3.5b/c: standard OpenPGP v6 binary SEIPDv2 attachment + PKESK K_file wrap.
      const originalBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const binRes = await encryptBinaryForRecipients({
        bytes: originalBytes,
        fileName: "proof.png",
        mimeType: "image/png",
        recipientPublicKeysArmored: [kp2.publicKeyArmored],
      });
      expect(binRes.ciphertextBytes.byteLength).toBeGreaterThan(20);
      expect(binRes.ciphertextSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(binRes.encryptedFileKeyPacket).toContain("-----BEGIN PGP MESSAGE-----");

      const decryptedBin = await decryptBinaryAttachment({
        ciphertextBytes: binRes.ciphertextBytes,
        ciphertextSha256: binRes.ciphertextSha256,
        encryptedFileKeyPacket: binRes.encryptedFileKeyPacket,
        privateKeyArmored: kp2.privateKeyArmored,
        passphrase: "rotated-passphrase-1234",
      });
      expect(Array.from(decryptedBin.bytes)).toEqual(Array.from(originalBytes));
      expect(decryptedBin.fileName).toBe("proof.png");
      expect(decryptedBin.mimeType).toBe("image/png");

      // Tampered ciphertext rejected by SHA-256 integrity check
      const tampered = new Uint8Array(binRes.ciphertextBytes);
      tampered[tampered.length - 1] ^= 0xff;
      await expect(
        decryptBinaryAttachment({
          ciphertextBytes: tampered,
          ciphertextSha256: binRes.ciphertextSha256,
          encryptedFileKeyPacket: binRes.encryptedFileKeyPacket,
          privateKeyArmored: kp2.privateKeyArmored,
          passphrase: "rotated-passphrase-1234",
        }),
      ).rejects.toThrow(/SHA-256/i);

      // FR-6.3 read-side configHash verification: decrypts and checks sha256(plaintext) === configHash
      const cfgPlaintext = "server { listen 443 ssl; ssl_protocols TLSv1.3; }";
      const cfgHash = await computeUtf8Sha256Hex(cfgPlaintext);
      const cfgEnc = await encryptForRecipients({
        plaintext: cfgPlaintext,
        recipientPublicKeysArmored: [kp2.publicKeyArmored],
      });
      const verifiedCfg = await decryptAndVerifyConfigSnapshot({
        armoredCiphertext: cfgEnc.armored,
        expectedConfigHash: cfgHash,
        privateKeyArmored: kp2.privateKeyArmored,
        passphrase: "rotated-passphrase-1234",
      });
      expect(verifiedCfg.plaintext).toBe(cfgPlaintext);
      expect(verifiedCfg.verifiedSha256).toBe(cfgHash);
      await expect(
        decryptAndVerifyConfigSnapshot({
          armoredCiphertext: cfgEnc.armored,
          expectedConfigHash: "0".repeat(64),
          privateKeyArmored: kp2.privateKeyArmored,
          passphrase: "rotated-passphrase-1234",
        }),
      ).rejects.toThrow(/FR-6\.3/);
    },
    // Several 64 MiB Argon2id derivations: ~10s alone, past 30s when the API and web suites share the CPU.
    90_000,
  );
});
