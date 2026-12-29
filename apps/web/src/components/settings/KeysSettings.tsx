"use client";

import { useCallback, useEffect, useState } from "react";
import { PasswordInput, Stack } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { NewSecret } from "@/components/ui/NewSecret";
import { secretNeeds } from "@/lib/secret-needs";
import { Button, ButtonLink } from "@/components/ui/Button";
import { StepUpCodeInput } from "@/components/workspace/StepUpCodeInput";
import { useOpenKey } from "@/components/workspace/key-session";
import { shortDate } from "@/lib/report-words";
import { formatFingerprint } from "@/lib/security-txt";
import styles from "./settings.module.css";
import { createReplacementKey, downloadTextFile, listMyKeys, revokeMyKey, type UserKeyRow } from "@/lib/settings-api";

export interface KeysSettingsProps {
  userName: string;
  userEmail: string;
  /** Revoking needs a fresh authenticator code, so without one the way to set it up is offered instead. */
  mfaEnabled: boolean;
  onRewrapNeeded: (reportIds: string[]) => void;
}

/**
 * FR-3.1 / FR-3.8a (3): the user's own encryption keys. Revoking a lost or compromised key removes it
 * from every report it could read; a replacement is generated in this browser and only its public half
 * is uploaded.
 */
export function KeysSettings({ userName, userEmail, mfaEnabled, onRewrapNeeded }: KeysSettingsProps) {
  const session = useOpenKey();
  const [keys, setKeys] = useState<UserKeyRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<UserKeyRow | null>(null);
  const [totp, setTotp] = useState("");
  const [busy, setBusy] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [confirm, setConfirm] = useState("");

  const load = useCallback(async (): Promise<{ keys: UserKeyRow[]; error: string | null }> => {
    try {
      return { keys: await listMyKeys(), error: null };
    } catch (err) {
      return { keys: [], error: err instanceof Error ? err.message : "Your keys could not be loaded." };
    }
  }, []);
  const apply = useCallback((r: { keys: UserKeyRow[]; error: string | null }) => {
    setKeys(r.keys);
    setError(r.error);
  }, []);
  const reload = useCallback(async () => apply(await load()), [apply, load]);

  useEffect(() => {
    let live = true;
    void load().then((r) => live && apply(r));
    return () => {
      live = false;
    };
  }, [load, apply]);

  const revoke = async () => {
    if (!revoking || busy) return;
    if (!/^\d{6}$/.test(totp)) return setError("Enter the 6-digit code from your authenticator app.");
    setBusy(true);
    setError(null);
    try {
      const result = await revokeMyKey(revoking.id, totp);
      const reportIds = result.organizations.flatMap((o) => o.affectedReportIds);
      setNotice(
        result.rewrapRequired
          ? `Key revoked and removed from ${reportIds.length} ${reportIds.length === 1 ? "report" : "reports"}. Re-seal those reports next, and make a new key so you can read new ones.`
          : "Key revoked. Make a new key to keep reading new reports.",
      );
      // A revoked key must not stay open in this tab.
      if (session?.fingerprint?.toLowerCase() === revoking.fingerprint.toLowerCase()) session.lock();
      if (reportIds.length) onRewrapNeeded(reportIds);
      setRevoking(null);
      setTotp("");
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The key could not be revoked.");
    } finally {
      setBusy(false);
    }
  };

  const generate = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    if (busy) return;
    if (passphrase.length < 12) return setError("Use a passphrase of at least 12 characters.");
    if (passphrase !== confirm) return setError("The passphrases do not match.");
    setBusy(true);
    setError(null);
    try {
      const created = await createReplacementKey({ name: userName, email: userEmail, passphrase });
      downloadTextFile(`bbt-private-key-${created.fingerprint.slice(0, 16)}.asc`, created.privateKeyArmored);
      setNotice("New key registered. Your private key was downloaded; keep it and its passphrase somewhere safe. It is not stored on the server.");
      setPassphrase("");
      setConfirm("");
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The new key could not be created.");
    } finally {
      setBusy(false);
    }
  };

  const hasActive = keys?.some((k) => k.isActive) ?? false;
  return (
    <Stack gap={18}>
      {error && <Note kind="bad" title="That did not work">{error}</Note>}
      {notice && <Note kind="ok" title={notice} />}
      {keys && keys.length > 0 && (
        <ul className={styles.rows}>
          {keys.map((k) => (
            <li key={k.id}>
              <span><span className="u-mono u-break">{formatFingerprint(k.fingerprint)}</span><small>Added {shortDate(k.createdAt)}</small></span>
              <span className="u-status" data-kind={k.isActive ? undefined : "bad"}>{k.isActive ? "Active" : "Revoked"}</span>
              {k.isActive ? <Button kind="plain" onClick={() => { setRevoking(k); setTotp(""); }}>Revoke</Button> : <span />}
            </li>
          ))}
        </ul>
      )}
      {keys && keys.length === 0 && !error && <p className="u-soft">You have no encryption keys yet.</p>}

      {revoking && (
        <Stack role="group" aria-label="Confirm key revocation" gap={18}>
          <p>
            Revoke only if the key or its passphrase is lost or exposed. It will be removed from every report it can read in all
            your organizations, and those reports will need to be re-sealed.
          </p>
          {mfaEnabled ? <StepUpCodeInput value={totp} onChange={setTotp} /> : <Note kind="wait" title="Turn on two-step sign-in first." action={<ButtonLink kind="quiet" href="#sign-in">Set it up</ButtonLink>}>Revoking a key needs a code from your authenticator app.</Note>}
          <div className="u-row">
            <Button kind="danger" disabled={busy || !mfaEnabled} onClick={revoke}>Revoke key</Button>
            <Button kind="plain" onClick={() => setRevoking(null)} disabled={busy}>Cancel</Button>
          </div>
        </Stack>
      )}

      {!hasActive && keys !== null && (
        <form onSubmit={generate} noValidate>
          <Stack gap={18}>
            <p><strong>Make a new key</strong></p>
            <NewSecret needs={secretNeeds(passphrase, { again: confirm })} label="Passphrase" description="It protects the private key file." value={passphrase} onChange={(e) => setPassphrase(e.currentTarget.value)} autoComplete="new-password" required />
            <PasswordInput label="Confirm passphrase" value={confirm} onChange={(e) => setConfirm(e.currentTarget.value)} autoComplete="new-password" required />
            <div className="u-row">
              <Button type="submit" disabled={busy}>Make and download the key</Button>
            </div>
          </Stack>
        </form>
      )}
    </Stack>
  );
}
