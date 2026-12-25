// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import * as openpgp from "openpgp";
import { createReportRewrapper } from "./openpgp-v6";
import { rewrapOneReport } from "./report-rewrap";

const V6 = { v6Keys: true, aeadProtect: true } as const;
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

async function keypair(name: string) {
  const { privateKey, publicKey } = await openpgp.generateKey({ type: "curve25519", userIDs: [{ name }], format: "armored", config: V6 });
  const fingerprint = (await openpgp.readKey({ armoredKey: publicKey })).getFingerprint().toLowerCase();
  return { privateKey, publicKey, fingerprint };
}

async function encrypt(text: string, publicKeys: string[]) {
  const encryptionKeys = await Promise.all(publicKeys.map((armoredKey) => openpgp.readKey({ armoredKey })));
  return String(await openpgp.encrypt({ message: await openpgp.createMessage({ text }), encryptionKeys, config: V6 }));
}

async function canRead(armoredMessage: string, privateKey: string): Promise<string | null> {
  try {
    const { data } = await openpgp.decrypt({
      message: await openpgp.readMessage({ armoredMessage }),
      decryptionKeys: await openpgp.readPrivateKey({ armoredKey: privateKey }),
    });
    return String(data);
  } catch {
    return null;
  }
}

describe("browser re-wrap (FR-3.8b)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("re-encrypts every object for the current keys, keeping Class C away from the researcher", async () => {
    const [stayer, leaver, newcomer, recovery, guest] = await Promise.all(
      ["Stayer", "Leaver", "Newcomer", "Recovery", "Guest"].map((n) => keypair(n)),
    );
    const oldB = [stayer.publicKey, leaver.publicKey, recovery.publicKey, guest.publicKey];
    const oldC = [stayer.publicKey, leaver.publicKey, recovery.publicKey];
    const fileKey = await openpgp.generateSessionKey({
      encryptionKeys: await openpgp.readKey({ armoredKey: stayer.publicKey }),
      config: V6,
    });
    const wrap = async (to: string[]) => String(await openpgp.encryptSessionKey({ data: fileKey.data, algorithm: fileKey.algorithm, encryptionKeys: await Promise.all(to.map((k) => openpgp.readKey({ armoredKey: k }))), format: "armored", config: V6 }));
    const inventory = {
      targetRecipientSetVersion: 7,
      titleCiphertext: await encrypt("SQL injection in search", oldB),
      encryptedPayload: await encrypt("Steps to reproduce", oldB),
      rejectionReasonCiphertext: null,
      riskRationaleCiphertext: await encrypt("Accepting until Q1", oldC),
      guestPublicKey: guest.publicKey,
      recoveryPublicKey: recovery.publicKey,
      defenderKeys: [
        { userId: "u-stay", fingerprint: stayer.fingerprint, publicKeyArmor: stayer.publicKey },
        { userId: "u-new", fingerprint: newcomer.fingerprint, publicKeyArmor: newcomer.publicKey },
      ],
      messages: [
        { id: "m-b", lane: "RESEARCHER_ORG", encryptedBody: await encrypt("Can you share the payload?", oldB) },
        { id: "m-c", lane: "REVIEWER_INTERNAL", encryptedBody: await encrypt("Looks real, escalate", oldC) },
      ],
      attachments: [
        {
          id: "a-1",
          originalFilenameCiphertext: await encrypt("poc.txt", oldB),
          encryptedFileKeyPacket: String(
            await openpgp.encryptSessionKey({
              data: fileKey.data,
              algorithm: fileKey.algorithm,
              encryptionKeys: await Promise.all(oldB.map((k) => openpgp.readKey({ armoredKey: k }))),
              format: "armored",
              config: V6,
            }),
          ),
        },
        { id: "a-2", area: "FIX_PROOF", originalFilenameCiphertext: await encrypt("firewall.png", oldC), encryptedFileKeyPacket: await wrap(oldC) },
      ],
      cvssHistory: [{ id: "c-1", explanationCiphertext: await encrypt("Network reachable", oldB), internalNotesCiphertext: null }],
      remediations: [{ id: "r-1", configArtifactCiphertext: null, remediationNotesCiphertext: await encrypt("Patched ORM", oldC) }],
      retests: [],
      justifications: [{ id: "j-1", justificationCiphertext: await encrypt("Regression in 2.3", oldC) }],
    };
    let submitted: Record<string, any> | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/rewrap-inventory")) return new Response(JSON.stringify(inventory), { status: 200 });
      if (url.endsWith("/rewrap")) {
        submitted = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });

    const rewrapper = await createReportRewrapper({ privateKeyArmored: stayer.privateKey, passphrase: "" });
    await rewrapOneReport("org-1", "rep-1", rewrapper);
    const body = submitted!;

    expect(body.targetRecipientSetVersion).toBe(7);
    expect(body.rejectionReasonCiphertext).toBeNull();
    expect(body.recipients.map((r: { userId: string }) => r.userId)).toEqual(["u-stay", "u-new"]);
    // Class B: the newcomer, recovery and the researcher can read it; the removed defender cannot.
    expect(await canRead(body.titleCiphertext, newcomer.privateKey)).toBe("SQL injection in search");
    expect(await canRead(body.titleCiphertext, guest.privateKey)).toBe("SQL injection in search");
    expect(await canRead(body.titleCiphertext, leaver.privateKey)).toBeNull();
    expect(await canRead(body.rewrappedMessages[0].encryptedBody, guest.privateKey)).toBe("Can you share the payload?");
    // DEC-048: a file kept for the team stays closed to the researcher after re-sealing, its name and its key.
    const [shared, kept] = body.rewrappedAttachments;
    expect(await canRead(shared.originalFilenameCiphertext, guest.privateKey)).toBe("poc.txt");
    expect(await canRead(kept.originalFilenameCiphertext, newcomer.privateKey)).toBe("firewall.png");
    expect(await canRead(kept.originalFilenameCiphertext, guest.privateKey)).toBeNull();
    const opens = async (packet: string, armoredKey: string) => openpgp.decryptSessionKeys({ message: await openpgp.readMessage({ armoredMessage: packet }), decryptionKeys: await openpgp.readPrivateKey({ armoredKey }) }).then((k) => k.length > 0, () => false);
    expect(await opens(shared.encryptedFileKeyPacket, guest.privateKey)).toBe(true);
    expect(await opens(kept.encryptedFileKeyPacket, newcomer.privateKey)).toBe(true);
    expect(await opens(kept.encryptedFileKeyPacket, guest.privateKey)).toBe(false);
    // Class C: defenders and recovery only.
    expect(await canRead(body.rewrappedMessages[1].encryptedBody, recovery.privateKey)).toBe("Looks real, escalate");
    expect(await canRead(body.rewrappedMessages[1].encryptedBody, guest.privateKey)).toBeNull();
    expect(await canRead(body.riskRationaleCiphertext, guest.privateKey)).toBeNull();
    expect(await canRead(body.rewrappedJustifications[0].justificationCiphertext, newcomer.privateKey)).toBe("Regression in 2.3");
    expect(await canRead(body.rewrappedRemediations[0].remediationNotesCiphertext, leaver.privateKey)).toBeNull();
    // The attachment's file key opens for the newcomer, not the leaver.
    const unwrap = async (privateKey: string) => {
      try {
        const [sk] = await openpgp.decryptSessionKeys({
          message: await openpgp.readMessage({ armoredMessage: body.rewrappedAttachments[0].encryptedFileKeyPacket }),
          decryptionKeys: await openpgp.readPrivateKey({ armoredKey: privateKey }),
        });
        return toHex(sk.data);
      } catch {
        return null;
      }
    };
    expect(await unwrap(newcomer.privateKey)).toBe(toHex(fileKey.data));
    expect(await unwrap(leaver.privateKey)).toBeNull();
    // Hashes cover the new SEIPDv2 bodies.
    expect(body.payloadBodySha256).toMatch(/^[0-9a-f]{64}$/);
    expect(body.rewrappedMessages[0].bodySha256).toMatch(/^[0-9a-f]{64}$/);
  }, 90_000);

  it("refuses to re-encrypt when no defender key would remain", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ defenderKeys: [], recoveryPublicKey: "R", messages: [] }), { status: 200 }),
    );
    const rewrapper = { rewrapText: vi.fn(), rewrapSessionKeyPacket: vi.fn() };
    await expect(rewrapOneReport("org-1", "rep-1", rewrapper)).rejects.toThrow(/No active defender key/);
    expect(rewrapper.rewrapText).not.toHaveBeenCalled();
  });
});
