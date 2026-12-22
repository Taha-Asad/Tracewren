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
import { useNextPath, withNext } from "@/lib/next-path";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [lostPhone, setLostPhone] = useState(false);
  const next = useNextPath();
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

    if (showMfa && lostPhone && !/^[A-Za-z0-9 -]{16,24}$/.test(recoveryCode.trim())) {
      setErrorMessage("Enter one of your saved recovery codes, for example ABCD-EFGH-JKMN-PQRS.");
      return;
    }
    if (showMfa && !lostPhone && totpCode.trim().length !== 6) {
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
          totpCode: showMfa && !lostPhone ? totpCode.trim() : undefined,
          recoveryCode: showMfa && lostPhone ? recoveryCode.trim() : undefined,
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

      const memberships = Array.isArray(loginData.memberships)
        ? (loginData.memberships as Array<{ role?: string; organizationSlug?: string; onboardingCompletedAt?: string | null }>)
        : [];
      const hasCompletedOrg = memberships.some((m) => Boolean(m.onboardingCompletedAt));
      const pendingOwnerOrg = !hasCompletedOrg
        ? memberships.find(
            (m) =>
              m.role === "ORG_OWNER" &&
              m.onboardingCompletedAt === null &&
              typeof m.organizationSlug === "string" &&
              m.organizationSlug.length > 0,
          )
        : undefined;
      const destination = next
        ? next
        : memberships.length === 0
          ? "/hunter/reports"
          : pendingOwnerOrg
            ? `/onboarding?slug=${encodeURIComponent(pendingOwnerOrg.organizationSlug!)}`
            : "/workspace";
      setSuccessMessage(
        next
          ? "Signed in. Taking you back"
          : destination.startsWith("/onboarding")
            ? "Signed in. Continuing workspace setup"
            : destination === "/workspace"
              ? "Signed in. Opening your workspace"
              : "Signed in. Opening your reports",
      );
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
      title={showMfa ? (lostPhone ? "Use a recovery code." : "Enter your code.") : "Welcome back."}
      subtitle={showMfa ? lostPhone ? "One of the ten codes you saved when you turned on two-step sign-in. Each works once." : "Open your authenticator app and find BugBountyTracker." : undefined}
      art={showMfa ? (errorMessage && totpCode ? <AuthenticatorWrong width={430} /> : <Authenticator width={430} />) : undefined}
      caption={showMfa ? "Owners always sign in with two steps." : undefined}
      footer={
        showMfa ? undefined : (
          <>
            <Link href="/auth/reset-password">Reset password</Link>
            <Link href={withNext("/auth/register", next)}>Create an account</Link>
            <Link href="/workspace/new">Start a program</Link>
            <Link href="/programs">Report without an account</Link>
          </>
        )
      }
    >
      <form onSubmit={handleSubmit} noValidate>
        <Stack gap={18}>
          {errorMessage && !mfaAsked && <Note kind="bad" title="Could not sign you in">{errorMessage}</Note>}
          {successMessage && <Note kind="ok" title={successMessage} />}
          {!showMfa && (
            <>
              <TextInput label="Email" type="email" required value={email} onChange={(e) => setEmail(e.currentTarget.value)} disabled={loading} autoComplete="email" />
              <PasswordInput label="Password" required value={password} onChange={(e) => setPassword(e.currentTarget.value)} disabled={loading} autoComplete="current-password" />
            </>
          )}
          {showMfa && lostPhone && (
            <TextInput label="Recovery code" required value={recoveryCode} onChange={(e) => setRecoveryCode(e.currentTarget.value.toUpperCase())} maxLength={24} disabled={loading} autoComplete="off" spellCheck={false} autoFocus />
          )}
          {showMfa && !lostPhone && (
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
            <div className="u-row">
              <Button kind="plain" icon="key" onClick={() => { setLostPhone(!lostPhone); setErrorMessage(null); setMfaAsked(false); }}>{lostPhone ? "Use the authenticator app" : "I lost my phone"}</Button>
              <Button kind="plain" icon="back" onClick={() => { setShowMfa(false); setLostPhone(false); setErrorMessage(null); setMfaAsked(false); }}>Use a different account</Button>
            </div>
          ) : null}
        </Stack>
      </form>
    </AuthFrame>
  );
}
