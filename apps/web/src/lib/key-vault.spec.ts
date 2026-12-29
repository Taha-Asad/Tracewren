// @vitest-environment node
import { describe, it, expect } from "vitest";
import * as openpgp from "openpgp";
import { generateOpenPgpV6Keypair } from "./openpgp-v6";
import {
  clearKeyVault,
  deleteEncryptedKey,
  listEncryptedKeys,
  loadEncryptedKey,
  saveEncryptedKey,
} from "./key-vault";

/** Minimal in-memory IDBFactory shim for deterministic unit testing of IndexedDB vault logic. */
function createMockIdbFactory(): IDBFactory {
  const stores = new Map<string, Map<string, any>>();

  const makeReq = <T>(compute: () => T): IDBRequest<T> => {
    const req: any = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      try {
        req.result = compute();
        req.onsuccess?.({ target: req });
      } catch (err) {
        req.error = err;
        req.onerror?.({ target: req });
      }
    });
    return req;
  };

  return {
    open: () => {
      const req: any = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
      const db: any = {
        objectStoreNames: { contains: (name: string) => stores.has(name) },
        createObjectStore: (name: string) => {
          stores.set(name, new Map());
          return { createIndex: () => ({}) };
        },
        close: () => {},
        transaction: (storeName: string) => {
          const map = stores.get(storeName) ?? new Map();
          const tx: any = { oncomplete: null, onabort: null, error: null };
          const scheduleComplete = () => queueMicrotask(() => tx.oncomplete?.());
          tx.objectStore = () => ({
            put: (val: any) => makeReq(() => { map.set(val.fingerprint, val); scheduleComplete(); return val.fingerprint; }),
            get: (key: string) => makeReq(() => { scheduleComplete(); return map.get(key); }),
            getAll: () => makeReq(() => { scheduleComplete(); return Array.from(map.values()); }),
            delete: (key: string) => makeReq(() => { map.delete(key); scheduleComplete(); return undefined; }),
            clear: () => makeReq(() => { map.clear(); scheduleComplete(); return undefined; }),
          });
          return tx;
        },
      };
      req.result = db;
      queueMicrotask(() => {
        if (!stores.has("encrypted_keys")) req.onupgradeneeded?.({ target: req });
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  } as unknown as IDBFactory;
}

describe("IndexedDB Encrypted Key Vault (FR-3.1, FR-3.2)", () => {
  it("enforces RFC 9580 v6, fingerprint match, and Argon2id S2K protection before persisting", async () => {
    const idb = createMockIdbFactory();
    const kp = await generateOpenPgpV6Keypair({
      name: "Vault Defender",
      email: "vault@bbt.local",
      passphrase: "VaultStrongPassphrase123!",
    });

    // Rejects mismatched fingerprint
    await expect(
      saveEncryptedKey(
        {
          fingerprint: "f".repeat(64),
          userId: "u-1",
          label: "Wrong FP",
          publicKeyArmored: kp.publicKeyArmored,
          privateKeyArmored: kp.privateKeyArmored,
          createdAt: kp.createdAt,
        },
        idb,
      ),
    ).rejects.toThrow(/does not match/i);

    // Rejects unencrypted private key (no Argon2id protection)
    const unenc = await openpgp.generateKey({
      type: "curve25519",
      userIDs: [{ name: "Plain", email: "plain@bbt.local" }],
      config: { v6Keys: true, aeadProtect: true },
    });
    const unencFp = (await openpgp.readKey({ armoredKey: unenc.publicKey })).getFingerprint().toLowerCase();
    await expect(
      saveEncryptedKey(
        {
          fingerprint: unencFp,
          userId: "u-1",
          label: "Unencrypted",
          publicKeyArmored: unenc.publicKey,
          privateKeyArmored: unenc.privateKey,
          createdAt: new Date().toISOString(),
        },
        idb,
      ),
    ).rejects.toThrow(/Argon2id/i);

    // Accepts valid Argon2id-protected RFC 9580 v6 private key
    const saved = await saveEncryptedKey(
      {
        fingerprint: kp.fingerprint.toUpperCase(),
        userId: "u-1",
        label: "Defender Key",
        publicKeyArmored: kp.publicKeyArmored,
        privateKeyArmored: kp.privateKeyArmored,
        createdAt: kp.createdAt,
      },
      idb,
    );
    expect(saved.fingerprint).toBe(kp.fingerprint);
    expect((await loadEncryptedKey(kp.fingerprint, idb))?.label).toBe("Defender Key");
    expect(await listEncryptedKeys("u-1", idb)).toHaveLength(1);
    expect(await listEncryptedKeys("u-other", idb)).toHaveLength(0);

    await deleteEncryptedKey(kp.fingerprint, idb);
    expect(await loadEncryptedKey(kp.fingerprint, idb)).toBeNull();

    await saveEncryptedKey(
      {
        fingerprint: kp.fingerprint,
        userId: "u-1",
        label: "Second",
        publicKeyArmored: kp.publicKeyArmored,
        privateKeyArmored: kp.privateKeyArmored,
        createdAt: kp.createdAt,
      },
      idb,
    );
    await clearKeyVault(idb);
    expect(await listEncryptedKeys(undefined, idb)).toEqual([]);
  }, 20_000);
});
