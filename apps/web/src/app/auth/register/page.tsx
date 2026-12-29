"use client";

import { useState } from "react";
import Link from "next/link";
import { PasswordInput, Stack, TextInput } from "@mantine/core";
import { Figure } from "@/components/figures/Figure";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { AuthSteps } from "@/components/auth/AuthSteps";
import { Note, Pairs } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { NewSecret } from "@/components/ui/NewSecret";
import { secretNeeds } from "@/lib/secret-needs";
import { registerResearcher } from "@/lib/account-api";
import { saveEncryptedKey } from "@/lib/key-vault";
import { downloadTextFile } from "@/lib/settings-api";
import { setCachedAuthUser } from "@/lib/auth-session-cache";
import { ConsentCheck } from "@/components/legal/ConsentCheck";
import { consentFields, needsConsent, useLegalVersions } from "@/lib/legal";
import { useNextPath, useQueryValue, withNext } from "@/lib/next-path";

const STEPS = ["Your account", "Encryption key"];

/** SCR-09 /auth/register: researcher accounts, in two steps. Organizations are created at /workspace/new. */
export default function RegisterPage() {
  const [step, setStep] = useState<1 | 2>(1);
  const [fullName, setFullName] = useState("");
  const next = useNextPath();
  // An invitation is tied to one address, so its link fills it in.
  const invited = useQueryValue("email") ?? "";
  const legal = useLegalVersions();
  const [agreed, setAgreed] = useState(false);
  const [typedEmail, setEmail] = useState<string | null>(null);
  const email = typedEmail ?? invited;
  const [password, setPassword] = useState("");
  const [keyPassphrase, setKeyPassphrase] = useState("");
  const [keyConfirm, setKeyConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ fingerprint: string } | null>(null);

  const continueToKey = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter a valid email address.");
    if (password.length < 12) return setError("Use at least 12 characters for the password.");
    if (needsConsent(legal) && !agreed) return setError("Read and accept the documents to continue.");
    setError(null);
    setStep(2);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (keyPassphrase.length < 12) return setError("Use at least 12 characters for the key passphrase.");
    if (keyPassphrase === password) return setError("Use a key passphrase that differs from your password.");
    if (keyPassphrase !== keyConfirm) return setError("The two key passphrases do not match.");
    setBusy(true);
    setError(null);
    try {
      const out = await registerResearcher({ email, password, fullName, keyPassphrase, consent: consentFields(legal) });
      downloadTextFile(`bugbountytracker-key-${out.fingerprint.slice(0, 16)}.asc`, out.privateKeyArmored);
      setCachedAuthUser(out.user);
      // Keep the locked key in this browser too, so replies open here without the file.
      await saveEncryptedKey({ fingerprint: out.fingerprint, userId: out.user.id, label: "Key made with this account", publicKeyArmored: out.publicKeyArmored, privateKeyArmored: out.privateKeyArmored, createdAt: new Date().toISOString() }).catch(() => undefined);
      setCreated({ fingerprint: out.fingerprint });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The account could not be created.");
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <AuthFrame title="Account created" subtitle="Your key file was downloaded to this device." art={<Figure name="recovery" width={400} />} caption="We cannot recover the key file. Keep a second copy." footer={<Link href="/hunter/reports">Your reports</Link>}>
        <Note kind="wait" title="Keep the file and its passphrase somewhere safe.">Replies to your reports are sealed to this key.</Note>
        <Pairs rows={[["Key fingerprint", <span key="f" className="u-mono">{created.fingerprint.match(/.{1,4}/g)?.join(" ")}</span>]]} />
        <ButtonLink href={next ?? "/programs"} size="lg">{next ? "Continue" : "Find a program"}</ButtonLink>
      </AuthFrame>
    );
  }

  const footer = <span className="u-row" style={{ gap: 8 }}>Already have one? <Link href={withNext("/auth/login", next)}>Sign in</Link></span>;
  const problem = error && <Note kind="bad" title={error} />;

  if (step === 1) {
    return (
      <AuthFrame title="Create your account." subtitle="For sending reports and following each one to its fix." footer={footer} art={<Figure name="keys" width={400} />} caption="Only people holding a key can open a report.">
        <AuthSteps steps={STEPS} current={1} />
        <form onSubmit={continueToKey} noValidate>
          <Stack gap={18}>
            {problem}
            <TextInput label="Name or handle (optional)" value={fullName} onChange={(e) => setFullName(e.currentTarget.value)} autoComplete="nickname" maxLength={80} />
            <TextInput label="Email" type="email" value={email} onChange={(e) => setEmail(e.currentTarget.value)} autoComplete="email" required />
            <NewSecret needs={secretNeeds(password, { max: 128 })} label="Password" description="A short sentence works well." value={password} onChange={(e) => setPassword(e.currentTarget.value)} autoComplete="new-password" required />
            <ConsentCheck versions={legal} checked={agreed} onChange={setAgreed} />
            <Button type="submit" size="lg">Continue</Button>
            <ButtonLink href="/programs" size="lg" kind="quiet">Report without an account</ButtonLink>
          </Stack>
        </form>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame title="Make your key." subtitle="It is made in this browser. The passphrase locks the file you download, and a password reset never changes it." footer={footer} art={<Figure name="sent" width={400} />} caption="A password opens your account. A key opens your reports.">
      <AuthSteps steps={STEPS} current={2} />
      <form onSubmit={submit} noValidate>
        <Stack gap={18}>
          {problem}
          <NewSecret needs={secretNeeds(keyPassphrase, { unlike: { value: password, name: "password" }, again: keyConfirm })} label="Key passphrase" description="Four or more unrelated words is ideal." value={keyPassphrase} onChange={(e) => setKeyPassphrase(e.currentTarget.value)} autoComplete="new-password" required />
          <PasswordInput label="Confirm key passphrase" value={keyConfirm} onChange={(e) => setKeyConfirm(e.currentTarget.value)} autoComplete="new-password" required />
          <div className="u-row">
            <Button type="submit" size="lg" busy={busy} disabled={busy}>{busy ? "Making your key" : "Create account"}</Button>
            <Button size="lg" kind="quiet" disabled={busy} onClick={() => { setError(null); setStep(1); }}>Back</Button>
          </div>
          <p className="u-sm u-soft">Creating the account downloads your key file.</p>
        </Stack>
      </form>
    </AuthFrame>
  );
}
