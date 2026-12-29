"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PasswordInput, Stack, Textarea } from "@mantine/core";
import { Figure } from "@/components/figures/Figure";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { Note, Pairs } from "@/components/ui/Bits";
import { BRAND } from "@/lib/brand";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import {
  decryptGuestRecoveryPackage,
  GuestRecoveryBundleInner,
  GuestRecoveryPackage,
} from "@/lib/openpgp-v6";
import { saveEncryptedKey } from "@/lib/key-vault";
import { FilePick } from "@/components/ui/FilePick";

export default function GuestReportRestorePage() {
  const router = useRouter();
  const [rawJson, setRawJson] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restored, setRestored] = useState<GuestRecoveryBundleInner | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const handleFile = (file: File | null) => {
    setFile(file);
    if (!file) return setRawJson("");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setRawJson(reader.result);
        setError(null);
      }
    };
    reader.readAsText(file);
  };

  const handleRestore = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setRestoring(true);
    try {
      const parsed = JSON.parse(rawJson) as GuestRecoveryPackage;
      if (
        !parsed ||
        parsed.version !== 1 ||
        parsed.format !== "openpgp-symenc-seipdv2" ||
        !parsed.encrypted_recovery_bundle
      ) {
        throw new Error(`This is not a recovery file from ${BRAND}.`);
      }
      const inner = await decryptGuestRecoveryPackage(parsed, passphrase);

      // FR-1.6b / FR-3.2: Persist ONLY the Argon2id-protected OpenPGP v6 private key in IndexedDB.
      // Never write the guest bearer token or private key into sessionStorage/localStorage.
      let fingerprint = (parsed.key_fingerprint || "").trim().toLowerCase();
      let publicKeyArmored = "";
      if (!/^[0-9a-f]{64}$/.test(fingerprint)) {
        const openpgp = await import("openpgp");
        const privKey = await openpgp.readPrivateKey({ armoredKey: inner.armored_private_key });
        fingerprint = privKey.getFingerprint().toLowerCase();
        publicKeyArmored = privKey.toPublic().armor();
      }
      await saveEncryptedKey({
        fingerprint,
        userId: `guest:${inner.report_id}`,
        label: `Guest report ${inner.report_id}`,
        publicKeyArmored,
        privateKeyArmored: inner.armored_private_key,
        createdAt: new Date().toISOString(),
      });

      setRestored(inner);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Check the file and the passphrase.",
      );
    } finally {
      setRestoring(false);
    }
  };

  if (restored) {
    return (
      <AuthFrame title="You are back in." subtitle="Your key is saved in this browser, still locked by your passphrase." art={<Figure name="sent" width={400} />} caption="The private link lives only in this visit. Next time, use the file again.">
        <div data-testid="restored-session-card" style={{ display: "grid", gap: 22 }}>
          <Pairs rows={[["Report", <span key="r" className="u-mono">{restored.report_id}</span>]]} />
          <Button size="lg" trail="arrow" onClick={() => router.push(`/report/track/${encodeURIComponent(restored.report_id)}#token=${encodeURIComponent(restored.access_token)}`)}>Open my report</Button>
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      title="Get back to your report."
      subtitle="Use the recovery file you saved when you sent it. It is opened in this browser and not uploaded."
      art={error ? <Figure name="recoveryWrong" width={400} /> : <Figure name="recovery" width={400} />}
      caption="No account needed. The file and its passphrase are enough."
      footer={<span>Lost the file? We cannot recreate it. You can still <Link href="/programs">send a new report</Link> and mention the old number.</span>}
    >
      <form onSubmit={handleRestore} noValidate>
        <Stack gap={18}>
          {error && <Note kind="bad" title="That did not open the file">{error}</Note>}
          <FilePick label="Recovery file" hint="It ends in .bbt-recovery.json" accept=".json,application/json" file={file} onPick={handleFile} />
          <details>
            <summary className="u-link" style={{ cursor: "pointer" }}>Paste the file’s contents instead</summary>
            <Textarea label="Contents of .bbt-recovery.json" autosize minRows={4} maxRows={8} value={rawJson} onChange={(e) => setRawJson(e.currentTarget.value)} spellCheck={false} />
          </details>
          <PasswordInput label="Recovery passphrase" value={passphrase} onChange={(e) => setPassphrase(e.currentTarget.value)} required autoComplete="off" />
          <Button type="submit" size="lg" busy={restoring} disabled={restoring || !rawJson.trim() || !passphrase}>{restoring ? "Opening" : "Open my report"}</Button>
        </Stack>
      </form>
    </AuthFrame>
  );
}
