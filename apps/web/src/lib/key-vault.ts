/**
 * Browser IndexedDB Encrypted Keystore (SRS FR-3.1, FR-3.2).
 *
 * Security invariants:
 * - Stores ONLY Argon2id-passphrase-encrypted armored OpenPGP v6 private keys.
 * - NEVER stores plaintext passphrases or decrypted private key material.
 * - Rejects any key string that does not look like an armored PGP PRIVATE KEY BLOCK.
 */

export interface StoredEncryptedKeyRecord {
  fingerprint: string;
  userId: string;
  label: string;
  publicKeyArmored: string;
  privateKeyArmored: string;
  createdAt: string;
  updatedAt: string;
}

const DB_NAME = "bbt_key_vault_v1";
const DB_VERSION = 1;
const STORE_NAME = "encrypted_keys";

function getIndexedDb(factoryOverride?: IDBFactory): IDBFactory {
  const idb = factoryOverride ?? (typeof globalThis !== "undefined" ? globalThis.indexedDB : undefined);
  if (!idb) {
    throw new Error("IndexedDB is not available in this browser environment.");
  }
  return idb;
}

function openVaultDb(factoryOverride?: IDBFactory): Promise<IDBDatabase> {
  const idb = getIndexedDb(factoryOverride);
  return new Promise((resolve, reject) => {
    const req = idb.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "fingerprint" });
        store.createIndex("by_user", "userId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB key vault."));
  });
}

function runTx<T>(
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>,
  factoryOverride?: IDBFactory,
): Promise<T> {
  return openVaultDb(factoryOverride).then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode);
        const store = tx.objectStore(STORE_NAME);
        const req = op(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error("IndexedDB key vault request failed."));
        tx.oncomplete = () => db.close();
        tx.onabort = () => {
          db.close();
          reject(tx.error ?? new Error("IndexedDB key vault transaction aborted."));
        };
      }),
  );
}

export async function saveEncryptedKey(
  record: Omit<StoredEncryptedKeyRecord, "updatedAt">,
  factoryOverride?: IDBFactory,
): Promise<StoredEncryptedKeyRecord> {
  const fp = record.fingerprint.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(fp)) {
    throw new Error("Key fingerprint must be a 64-character hex RFC 9580 v6 SHA-256 fingerprint.");
  }
  if (!record.privateKeyArmored.includes("-----BEGIN PGP PRIVATE KEY BLOCK-----")) {
    throw new Error("Only ASCII-armored OpenPGP private key blocks may be stored in the vault.");
  }

  // FR-3.1 / FR-3.2: Cryptographically verify RFC 9580 v6 key, fingerprint match, and Argon2id S2K protection
  const openpgp = await import("openpgp");
  const privKey = await openpgp.readPrivateKey({ armoredKey: record.privateKeyArmored });
  const keyPacket = privKey.keyPacket as unknown as { version?: number; s2k?: { type?: string } };
  if (keyPacket.version !== 6) {
    throw new Error("Only RFC 9580 OpenPGP v6 private keys may be stored in the vault.");
  }
  const derivedFp = privKey.getFingerprint().toLowerCase();
  if (derivedFp !== fp) {
    throw new Error("Supplied fingerprint does not match the parsed OpenPGP v6 private key.");
  }
  if (privKey.isDecrypted() || keyPacket.s2k?.type !== "argon2") {
    throw new Error("Private key must be passphrase-encrypted with Argon2id S2K before saving to IndexedDB (FR-3.2).");
  }

  const full: StoredEncryptedKeyRecord = {
    ...record,
    fingerprint: derivedFp,
    updatedAt: new Date().toISOString(),
  };
  await runTx("readwrite", (store) => store.put(full), factoryOverride);
  return full;
}

export async function loadEncryptedKey(
  fingerprint: string,
  factoryOverride?: IDBFactory,
): Promise<StoredEncryptedKeyRecord | null> {
  const fp = fingerprint.trim().toLowerCase();
  const res = await runTx<StoredEncryptedKeyRecord | undefined>(
    "readonly",
    (store) => store.get(fp),
    factoryOverride,
  );
  return res ?? null;
}

export async function listEncryptedKeys(
  userId?: string,
  factoryOverride?: IDBFactory,
): Promise<StoredEncryptedKeyRecord[]> {
  const all = await runTx<StoredEncryptedKeyRecord[]>(
    "readonly",
    (store) => store.getAll(),
    factoryOverride,
  );
  const items = Array.isArray(all) ? all : [];
  return userId ? items.filter((k) => k.userId === userId) : items;
}

export async function deleteEncryptedKey(
  fingerprint: string,
  factoryOverride?: IDBFactory,
): Promise<void> {
  const fp = fingerprint.trim().toLowerCase();
  await runTx("readwrite", (store) => store.delete(fp), factoryOverride);
}

export async function clearKeyVault(factoryOverride?: IDBFactory): Promise<void> {
  await runTx("readwrite", (store) => store.clear(), factoryOverride);
}
