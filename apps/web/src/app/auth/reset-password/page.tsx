"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PasswordInput, Stack, TextInput } from "@mantine/core";
import { Figure } from "@/components/figures/Figure";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { Note } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { NewSecret } from "@/components/ui/NewSecret";
import { secretNeeds } from "@/lib/secret-needs";
import { confirmPasswordReset, requestPasswordReset } from "@/lib/account-api";

function RequestForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter the email address you sign in with.");
    setBusy(true);
    setError(null);
    try {
      await requestPasswordReset(email);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The reset request could not be sent.");
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Note kind="ok" title="Check your email.">If an account uses {email.trim()}, a reset link is on its way. It works once and expires in 30 minutes.</Note>
    );
  }
  return (
    <form onSubmit={submit} noValidate>
      <Stack gap={18}>
        {error && <Note kind="bad" title={error} />}
        <TextInput
          label="Email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.currentTarget.value)}
          required
        />
        <Button type="submit" size="lg" disabled={busy}>Send reset link</Button>
      </Stack>
    </form>
  );
}

function ConfirmForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 12) return setError("Use at least 12 characters.");
    if (password !== confirm) return setError("The two passwords do not match.");
    setBusy(true);
    setError(null);
    try {
      await confirmPasswordReset(token, password);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The password could not be reset.");
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Stack gap={18}>
        <Note kind="ok" title="Password changed.">Every device that was signed in has been signed out.</Note>
        <ButtonLink href="/auth/login" size="lg">Sign in</ButtonLink>
      </Stack>
    );
  }
  return (
    <form onSubmit={submit} noValidate>
      <Stack gap={18}>
        {error && <Note kind="bad" title={error} />}
        <NewSecret
          needs={secretNeeds(password, { max: 128, again: confirm })}
          label="New password"
          description="A short sentence works well."
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.currentTarget.value)}
          required
        />
        <PasswordInput
          label="Confirm new password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.currentTarget.value)}
          required
        />
        <p className="u-sm u-soft">Your encryption keys and their passphrases do not change.</p>
        <Button type="submit" size="lg" disabled={busy}>Set new password</Button>
      </Stack>
    </form>
  );
}

function ResetPasswordContent() {
  const token = useSearchParams().get("token");
  const validToken = token && /^[0-9a-f]{64}$/.test(token) ? token : null;
  return (
    <AuthFrame
      title={validToken ? "Choose a new password." : "Reset your password."}
      art={token && !validToken ? <Figure name="expired" width={400} /> : validToken ? <Figure name="recovery" width={400} /> : <Figure name="mail" width={400} />}
      caption="A new password does not replace your encryption key. Keep your key backup."
      subtitle={
        validToken
          ? "Setting a new password signs out every device."
          : "We will email you a link to choose a new password."
      }
      footer={<Link href="/auth/login">Back to sign in</Link>}
    >
      <Stack gap={18}>
        {token && !validToken && (
          <Note kind="bad" title="This reset link is not valid.">Ask for a new one below.</Note>
        )}
        {validToken ? <ConfirmForm token={validToken} /> : <RequestForm />}
      </Stack>
    </AuthFrame>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPasswordContent />
    </Suspense>
  );
}
