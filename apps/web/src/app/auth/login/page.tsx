"use client";

import { useState } from "react";
import Link from "next/link";
import { Checkbox, PasswordInput, Stack, TextInput } from "@mantine/core";
import { Authenticator } from "@/components/art/Authenticator";
import { AuthenticatorWrong } from "@/components/art/AuthenticatorWrong";
import { AuthFrame } from "@/components/auth/AuthFrame";
import frame from "@/components/auth/AuthFrame.module.css";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { setCachedAuthUser } from "@/lib/auth-session-cache";
import { isMfaRequiredResponse } from "@/lib/auth-login";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [showMfa, setShowMfa] = useState(false);
  const [mfaAsked, setMfaAsked] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setMfaAsked(false);
    setSuccessMessage(null);

    if (!email) {
      setErrorMessage("Enter your email.");
      return;
    }

    if (!password) {
      setErrorMessage("Enter your password.");
      return;
    }

    if (showMfa && totpCode.trim().length !== 6) {
      setErrorMessage("Enter the 6-digit code from your authenticator app.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email,
          password,
          totpCode: showMfa ? totpCode.trim() : undefined,
          rememberMe,
        }),
      });

      const loginData = await response.json().catch(() => null);
      if (isMfaRequiredResponse(loginData)) {
        setShowMfa(true);
        setMfaAsked(true);
        setErrorMessage(
          loginData.message || "This account signs in with two steps. Enter your 6-digit code.",
        );
        return;
      }

      if (!response.ok) {
        throw new Error(loginData?.message || "Email or password is wrong.");
      }
      if (!loginData?.success || !loginData.user) {
        throw new Error("The answer from our server did not include a valid session.");
      }

      if (loginData?.user) {
        setCachedAuthUser(loginData.user);
      }

      const destination =
        Array.isArray(loginData.memberships) && loginData.memberships.length === 0 ? "/hunter/reports" : "/workspace";
      setSuccessMessage("Signed in. Opening your workspace");
      setTimeout(() => {
        window.location.href = destination;
      }, 800);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "We could not reach the sign-in service. Try again in a moment.";
      setErrorMessage(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthFrame
      title={showMfa ? "Enter your code." : "Welcome back."}
      subtitle={showMfa ? "Open your authenticator app and find BugBountyTracker." : undefined}
      art={showMfa ? (errorMessage && totpCode ? <AuthenticatorWrong width={430} /> : <Authenticator width={430} />) : undefined}
      caption={showMfa ? "Owners always sign in with two steps." : undefined}
      footer={
        showMfa ? undefined : (
          <>
            <Link href="/auth/reset-password">Reset password</Link>
            <Link href="/auth/register">Create an account</Link>
            <Link href="/workspace/new">Start a program</Link>
            <Link href="/programs">Report without an account</Link>
          </>
        )
      }
    >
      <form onSubmit={handleSubmit} noValidate>
        <Stack gap={18}>
          {errorMessage && <Note kind={mfaAsked ? "info" : "bad"} title={mfaAsked ? "One more step" : "Could not sign you in"}>{errorMessage}</Note>}
          {successMessage && <Note kind="ok" title={successMessage} />}
          {!showMfa && (
            <>
              <TextInput label="Work email" type="email" required value={email} onChange={(e) => setEmail(e.currentTarget.value)} disabled={loading} autoComplete="email" />
              <PasswordInput label="Password" required value={password} onChange={(e) => setPassword(e.currentTarget.value)} disabled={loading} autoComplete="current-password" />
            </>
          )}
          {showMfa && (
            <TextInput
              label="Six-digit code"
              required
              inputMode="numeric"
              maxLength={6}
              value={totpCode}
              onChange={(e) => setTotpCode(e.currentTarget.value.replace(/\D/g, ""))}
              disabled={loading}
              autoComplete="one-time-code"
              autoFocus
              className={frame.code}
            />
          )}
          <Checkbox label="Keep me signed in for 30 days" checked={rememberMe} onChange={(e) => setRememberMe(e.currentTarget.checked)} disabled={loading} />
          <Button type="submit" size="lg" disabled={loading}>{loading ? "Signing in" : showMfa ? "Continue" : "Sign in"}</Button>
          {showMfa ? (
            <Button kind="plain" icon="back" onClick={() => { setShowMfa(false); setErrorMessage(null); setMfaAsked(false); }}>Use a different account</Button>
          ) : null}
        </Stack>
      </form>
    </AuthFrame>
  );
}
