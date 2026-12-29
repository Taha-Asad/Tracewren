"use client";

import { useEffect, useState } from "react";
import { PasswordInput, Stack } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { NewSecret } from "@/components/ui/NewSecret";
import { secretNeeds } from "@/lib/secret-needs";
import { Button } from "@/components/ui/Button";
import type { ProgramItem } from "@/components/workspace/types";
import { fetchServerPrograms } from "@/components/workspace/storage";
import { StepUpCodeInput } from "@/components/workspace/StepUpCodeInput";
import { TOTP_CODE_RE } from "@/lib/api-client";
import { generateOpenPgpV6Keypair, runRecoveryKeyDecryptionChallenge } from "@/lib/openpgp-v6";
import { formatFingerprint } from "@/lib/security-txt";
import styles from "./settings.module.css";
import { downloadTextFile, rotateRecoveryKey, type RecoveryRotationOutcome } from "@/lib/settings-api";

interface PendingKey {
  publicKeyArmored: string;
  fingerprint: string;
}

/**
 * FR-3.8c: replace the organization's offline recovery key on every program. The new key is made and
 * tested in this browser; its private half is downloaded and never uploaded. Existing reports must then
 * be re-encrypted so the new recovery key can open them.
 */
export function RecoveryKeySettings({ organizationId, isOwner, organizationName }: { organizationId: string; isOwner: boolean; organizationName: string }) {
  const [programs, setPrograms] = useState<ProgramItem[]>([]);
  const [passphrase, setPassphrase] = useState("");
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState<PendingKey | null>(null);
  const [totp, setTotp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<RecoveryRotationOutcome[] | null>(null);

  useEffect(() => {
    void fetchServerPrograms(organizationId).then((p) => setPrograms(p ?? []));
  }, [organizationId]);

  if (!isOwner) return <p className="u-soft">Only the organization owner can replace the recovery key.</p>;

  const generate = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    if (busy) return;
    if (passphrase.length < 16) return setError("Use a recovery passphrase of at least 16 characters.");
    if (passphrase !== confirm) return setError("The passphrases do not match.");
    setBusy(true);
    setError(null);
    try {
      const kp = await generateOpenPgpV6Keypair({ name: `${organizationName} recovery`, email: "recovery@invalid", passphrase });
      const works = await runRecoveryKeyDecryptionChallenge({ publicKeyArmored: kp.publicKeyArmored, privateKeyArmored: kp.privateKeyArmored, passphrase });
      if (!works) throw new Error("The new recovery key failed its test decryption. Nothing was changed.");
      downloadTextFile(`bbt-recovery-key-${kp.fingerprint.slice(0, 16)}.asc`, kp.privateKeyArmored);
      setPending({ publicKeyArmored: kp.publicKeyArmored, fingerprint: kp.fingerprint });
      setPassphrase("");
      setConfirm("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The recovery key could not be generated.");
    } finally {
      setBusy(false);
    }
  };

  const install = async () => {
    if (!pending || busy) return;
    if (!TOTP_CODE_RE.test(totp)) return setError("Enter the 6-digit code from your authenticator app.");
    setBusy(true);
    setError(null);
    try {
      const result = await rotateRecoveryKey({
        organizationId,
        programs: programs.map((p) => ({ id: p.id, name: p.name })),
        publicKeyArmored: pending.publicKeyArmored,
        fingerprint: pending.fingerprint,
        totpCode: totp,
      });
      setOutcomes(result);
      if (result.every((o) => o.ok)) setPending(null);
      setTotp("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The recovery key could not be installed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap={18}>
      {error && <Note kind="bad" title="That did not work">{error}</Note>}
      {outcomes && (
        <Note kind={outcomes.every((o) => o.ok) ? "ok" : "wait"} title={outcomes.every((o) => o.ok) ? "The new recovery key is in place." : "Some programs still use the old key."}>
          <ul className={styles.plainList}>
            {outcomes.map((o) => <li key={o.programId}>{o.ok ? `${o.programName}: new recovery key installed.` : `${o.programName}: ${o.error}`}</li>)}
          </ul>
          Re-seal your existing reports so the new key can open them too.
        </Note>
      )}
      {programs.length === 0 ? (
        <p className="u-soft">There are no programs yet.</p>
      ) : !pending ? (
        <form onSubmit={generate} noValidate>
          <Stack gap={18}>
            <p>
              Replace it if the recovery key file or its passphrase may be exposed, or when the people who held it leave. The new key
              covers {programs.length === 1 ? "your program" : `all ${programs.length} programs`}.
            </p>
            <NewSecret needs={secretNeeds(passphrase, { min: 16, again: confirm })} label="New recovery passphrase" description="Store it apart from the key file." value={passphrase} onChange={(e) => setPassphrase(e.currentTarget.value)} autoComplete="new-password" required />
            <PasswordInput label="Confirm passphrase" value={confirm} onChange={(e) => setConfirm(e.currentTarget.value)} autoComplete="new-password" required />
            <div className="u-row">
              <Button type="submit" disabled={busy}>Make, test and download</Button>
            </div>
          </Stack>
        </form>
      ) : (
        <Stack gap={18}>
          <p>
            New key <span className="u-mono u-break">{formatFingerprint(pending.fingerprint)}</span> passed its test decryption and the private key was
            downloaded. Confirm you have stored it, then install it.
          </p>
          <StepUpCodeInput value={totp} onChange={setTotp} />
          <div className="u-row">
            <Button disabled={busy} onClick={install}>Install on all programs</Button>
            <Button kind="plain" onClick={() => setPending(null)} disabled={busy}>Discard</Button>
          </div>
        </Stack>
      )}
    </Stack>
  );
}
