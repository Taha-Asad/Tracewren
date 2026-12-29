"use client";

import { useEffect, useRef, useState } from "react";
import { Checkbox, Modal, PasswordInput, Stack } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { FilePick } from "@/components/ui/FilePick";
import { listEncryptedKeys, saveEncryptedKey } from "@/lib/key-vault";
import { extractArmoredPrivateKey } from "@/lib/security-txt";
import { useKeySession } from "../key-session";

/** Keeps a key in this browser only while its passphrase still protects it. An unprotected file is never stored. */
export async function keepLockedKey(privateKeyArmored: string, userId: string): Promise<boolean> {
  const openpgp = await import("openpgp");
  const parsed = await openpgp.readPrivateKey({ armoredKey: privateKeyArmored });
  if (parsed.isDecrypted()) return false;
  await saveEncryptedKey({ fingerprint: parsed.getFingerprint().toLowerCase(), userId, label: "Workspace key", publicKeyArmored: parsed.toPublic().armor(), privateKeyArmored, createdAt: new Date().toISOString() });
  return true;
}

/** FR-3.2: opens the key kept in this browser, or one loaded from its backup file. Nothing here is uploaded. */
export function UnlockForm({ userId }: { userId: string }) {
  const { unlock } = useKeySession();
  const [stored, setStored] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const latest = useRef<File | null>(null);
  const [useFile, setUseFile] = useState(false);
  const [keep, setKeep] = useState(true);
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    listEncryptedKeys()
      .then((keys) => {
        // Keys that belong to reports sent without an account never open a workspace.
        const usable = keys.filter((k) => !k.userId.startsWith("guest:"));
        const mine = usable.filter((k) => k.userId === userId);
        const newest = (mine.length ? mine : usable).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
        if (live) setStored(newest?.privateKeyArmored ?? null);
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, [userId]);

  const loadFile = (next: File | null) => {
    setError(null);
    setFileError(null);
    setLoaded(null);
    setFile(next);
    latest.current = next;
    // A slow file must not replace one chosen after it.
    next?.text().then((text) => extractArmoredPrivateKey(text)).then((k) => { if (latest.current === next) setLoaded(k); }).catch((err: unknown) => { if (latest.current === next) setFileError(err instanceof Error ? err.message : "That file could not be read."); });
  };

  const fromFile = useFile || !stored;
  const key = fromFile ? loaded : stored;

  const submit = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    if (busy || !key || !passphrase) return;
    setBusy(true);
    setError(null);
    try {
      await unlock(key, passphrase);
      if (fromFile && keep) await keepLockedKey(key, userId).catch(() => false);
    } catch (err) {
      const reason = err instanceof Error ? err.message : "";
      setError(/passphrase/i.test(reason) && !/argon2/i.test(reason) ? "That passphrase does not open this key." : reason || "The key could not be opened.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <Stack gap={18}>
        {fromFile ? (
          <>
            <FilePick label="Your key file" hint="The one you saved when you made your key: .bbt-user-keys.json or .asc" accept=".json,.asc,.key,.txt" icon="key" file={file} onPick={loadFile} error={fileError} />
            <Checkbox label="Keep this key in this browser, still locked" checked={keep} onChange={(e) => setKeep(e.currentTarget.checked)} />
          </>
        ) : (
          <Note kind="lock" title="Your key is in this browser." action={<Button kind="plain" onClick={() => setUseFile(true)}>Use a file</Button>} />
        )}
        <PasswordInput label="Key passphrase" value={passphrase} onChange={(e) => setPassphrase(e.currentTarget.value)} autoComplete="off" data-autofocus />
        {error && <Note kind="bad" title="Not unlocked">{error}</Note>}
        <Button type="submit" size="lg" icon="unlock" busy={busy} disabled={busy || !key || !passphrase}>{busy ? "Unlocking" : "Unlock"}</Button>
        <p className="u-sm u-soft">Your key and passphrase stay on this device. It locks again after 15 minutes without use, or when you close the tab.</p>
      </Stack>
    </form>
  );
}

export function UnlockDialog({ userId }: { userId: string }) {
  const { asking, stopAsking } = useKeySession();
  return <Modal opened={asking} onClose={stopAsking} title="Unlock your reports" centered>{asking && <UnlockForm userId={userId} />}</Modal>;
}
