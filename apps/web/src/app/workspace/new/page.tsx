"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Checkbox, PasswordInput, Stack, TextInput } from "@mantine/core";
import { Figure } from "@/components/figures/Figure";
import QRCode from "qrcode";
import { AuthFrame } from "@/components/auth/AuthFrame";
import { AuthSteps } from "@/components/auth/AuthSteps";
import { AuthenticatorPairing } from "@/components/auth/AuthenticatorPairing";
import frame from "@/components/auth/AuthFrame.module.css";
import { Note } from "@/components/ui/Bits";
import { BRAND } from "@/lib/brand";
import { NewSecret } from "@/components/ui/NewSecret";
import { secretNeeds } from "@/lib/secret-needs";
import { Button } from "@/components/ui/Button";
import { ConsentCheck } from "@/components/legal/ConsentCheck";
import { consentFields, needsConsent, useLegalVersions } from "@/lib/legal";
import { verifyTotpClient } from "@/lib/totp-verify";
import { generateTotpSecret } from "@/lib/totp-secret";

const STEPS = ["Organization", "Owner account", "Authenticator"];

const COPY = {
  1: { title: "Name your workspace.", subtitle: "Researchers see this name on your program page." },
  2: { title: "Create the owner account.", subtitle: "The owner manages people, keys and programs." },
  3: { title: "Turn on two-step sign-in.", subtitle: "An owner account needs it before the workspace exists." },
};

const SCENES = {
  1: { art: <Figure name="queue" width={400} />, caption: "Reports arrive here sealed. You decide who can open them." },
  2: { art: <Figure name="keys" width={400} />, caption: "Only people holding a key can open a report." },
  3: { art: <Figure name="authenticator" width={400} />, caption: "Owners always sign in with two steps." },
};

export default function CreateWorkspacePage() {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [orgName, setOrgName] = useState("");
  const [slug, setSlug] = useState("");
  const [domain, setDomain] = useState("");
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [mayPublish, setMayPublish] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const legal = useLegalVersions();

  // Mandatory TOTP MFA state (SRS §2.4.1)
  const [totpSecret, setTotpSecret] = useState<string>("");
  const [totpCode, setTotpCode] = useState<string>("");
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>("");

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Auto-generate clean slug from organization name
  useEffect(() => {
    if (!slugManuallyEdited && orgName) {
      const generated = orgName
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-");
      let cancelled = false;
      queueMicrotask(() => {
        if (!cancelled) setSlug(generated);
      });
      return () => {
        cancelled = true;
      };
    }
  }, [orgName, slugManuallyEdited]);

  // The landing page passes on the address typed there (/workspace/new?address=northstar).
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("address")?.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40);
    if (!wanted) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setSlugManuallyEdited(true);
      setSlug(wanted);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleOrganizationStep = (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessMessage(null);
    if (!orgName.trim() || !slug.trim()) {
      setErrorMessage("Enter the organization name and its program address.");
      return;
    }
    setErrorMessage(null);
    setStep(2);
  };

  const handleProceedToStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!orgName.trim() || !slug.trim() || !email.trim() || !password) {
      setErrorMessage("Fill in the email and the password.");
      return;
    }

    if (password.length < 12) {
      setErrorMessage("Use at least 12 characters for the password.");
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage("The two passwords do not match.");
      return;
    }

    if (!mayPublish) {
      setErrorMessage("Confirm that you may publish disclosure rules for this organization.");
      return;
    }

    if (needsConsent(legal) && !agreed) {
      setErrorMessage("Read and accept the documents to continue.");
      return;
    }

    const secret = generateTotpSecret();
    setTotpSecret(secret);

    const otpauthUrl = `otpauth://totp/${BRAND}:${encodeURIComponent(email.trim())}?secret=${secret}&issuer=${BRAND}`;
    try {
      const url = await QRCode.toDataURL(otpauthUrl, {
        width: 170,
        margin: 1,
      });
      setQrCodeDataUrl(url);
    } catch {
      // Fallback
    }

    setStep(3);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (totpCode.trim().length !== 6) {
      setErrorMessage("Enter the 6-digit code from your authenticator app.");
      return;
    }

    const isTotpValid = await verifyTotpClient(totpSecret, totpCode.trim());
    if (!isTotpValid) {
      setErrorMessage("Invalid authenticator code. Enter the one your app shows now.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch("/api/auth/register-organization", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          orgName: orgName.trim(),
          slug: slug.trim(),
          domain: domain.trim() || undefined,
          fullName: fullName.trim() || undefined,
          email: email.trim(),
          password,
          totpSecret,
          totpCode: totpCode.trim(),
          ...consentFields(legal),
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.message || "The workspace was not created. The address or email may already be in use."
        );
      }

      setSuccessMessage("Two-step sign-in is on and the workspace is created. Opening setup");
      setTimeout(() => {
        window.location.href = `/onboarding?slug=${encodeURIComponent(slug.trim())}`;
      }, 1000);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "We could not reach the server. Check your connection and try again.";
      setErrorMessage(message);
    } finally {
      setLoading(false);
    }
  };


  const onSubmit = step === 1 ? handleOrganizationStep : step === 2 ? handleProceedToStep2 : handleSubmit;
  const back = (to: 1 | 2) => () => {
    setErrorMessage(null);
    setStep(to);
  };

  const field = SCENES[step];
  return (
    <AuthFrame title={COPY[step].title} subtitle={COPY[step].subtitle} art={field.art} caption={field.caption} footer={<span className="u-row" style={{ gap: 8 }}>Already registered? <Link href="/auth/login">Sign in</Link></span>}>
      <AuthSteps steps={STEPS} current={step} />
      <form onSubmit={onSubmit} noValidate>
        <Stack gap={18}>
          {errorMessage && <Note kind="bad" title="Could not continue">{errorMessage}</Note>}
          {successMessage && <Note kind="ok" title={successMessage} />}

          {step === 1 && (
            <>
              <TextInput label="Company or team" required value={orgName} onChange={(e) => setOrgName(e.currentTarget.value)} autoComplete="organization" />
              <TextInput
                label="Program address"
                description={`Researchers report at /programs/${slug || "your-address"}`}
                required
                value={slug}
                onChange={(e) => {
                  setSlugManuallyEdited(true);
                  setSlug(e.currentTarget.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
                }}
                autoComplete="off"
                spellCheck={false}
              />
              <TextInput label="Your domain (optional)" description="You prove it is yours in a later step." value={domain} onChange={(e) => setDomain(e.currentTarget.value)} autoComplete="off" spellCheck={false} />
              <Button type="submit" size="lg">Continue</Button>
            </>
          )}

          {step === 2 && (
            <>
              <TextInput label="Full name (optional)" value={fullName} onChange={(e) => setFullName(e.currentTarget.value)} autoComplete="name" />
              <TextInput label="Work email" required type="email" value={email} onChange={(e) => setEmail(e.currentTarget.value)} autoComplete="email" />
              <NewSecret needs={secretNeeds(password, { max: 128, again: confirmPassword })} label="Password" description="A short sentence works well." required value={password} onChange={(e) => setPassword(e.currentTarget.value)} autoComplete="new-password" />
              <PasswordInput label="Repeat password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.currentTarget.value)} autoComplete="new-password" />
              <Checkbox required checked={mayPublish} onChange={(e) => setMayPublish(e.currentTarget.checked)} label="I may publish disclosure rules for this organization." />
              <ConsentCheck versions={legal} checked={agreed} onChange={setAgreed} />
              <div className="u-row">
                <Button type="submit" size="lg">Continue</Button>
                <Button size="lg" kind="quiet" onClick={back(1)}>Back</Button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <AuthenticatorPairing qr={qrCodeDataUrl} secret={totpSecret} />
              <TextInput
                label="Six-digit code"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.currentTarget.value.replace(/\D/g, "").slice(0, 6))}
                maxLength={6}
                inputMode="numeric"
                autoComplete="one-time-code"
                disabled={loading}
                className={frame.code}
              />
              <div className="u-row">
                <Button type="submit" size="lg" busy={loading} disabled={loading}>{loading ? "Creating the workspace" : "Create workspace"}</Button>
                <Button size="lg" kind="quiet" onClick={back(2)} disabled={loading}>Back</Button>
              </div>
            </>
          )}
        </Stack>
      </form>
    </AuthFrame>
  );
}
