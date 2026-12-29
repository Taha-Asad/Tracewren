"use client";

import { useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import QRCode from "qrcode";
import { verifyTotpClient } from "@/lib/totp-verify";
import { generateTotpSecret } from "@/lib/totp-secret";
import { generateOpenPgpV6Keypair, runRecoveryKeyDecryptionChallenge } from "@/lib/openpgp-v6";
import { saveEncryptedKey } from "@/lib/key-vault";
import { domainChallenge } from "@/lib/domain-challenge";
import { BRAND } from "@/lib/brand";
import { scopeLines, type Membership, type ProgramDetails, type UserProfile } from "./onboarding-shared";

/**
 * State, effects and handlers of the onboarding flow, moved verbatim out of app/onboarding/page.tsx
 * (1 kLoC ceiling). The page and each step read what they need from the returned object.
 */
export function useOnboardingFlow() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const slugParam = searchParams.get("slug");

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [, setMemberships] = useState<Membership[]>([]);
  const [activeOrg, setActiveOrg] = useState<Membership | null>(null);

  // Active step (1 to 8) & max unlocked step
  const [activeStep, setActiveStep] = useState<number>(1);
  const [maxUnlockedStep, setMaxUnlockedStep] = useState<number>(1);

  // Step 1: Workspace Identity
  const [orgName, setOrgName] = useState("");
  const [orgSlug, setOrgSlug] = useState("");
  const [step1Completed, setStep1Completed] = useState(false);
  const [step1Error, setStep1Error] = useState<string | null>(null);

  // Step 2: Authenticator MFA
  const [mfaSecret, setMfaSecret] = useState("");
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>("");
  const [mfaCode, setMfaCode] = useState("");
  const [mfaVerified, setMfaVerified] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);

  // Step 3: Domain Proof
  const [domainInput, setDomainInput] = useState("");
  const [domainVerified, setDomainVerified] = useState(false);
  const [domainVerifying, setDomainVerifying] = useState(false);
  const [domainCheckedTime, setDomainCheckedTime] = useState<string | null>(null);
  const [domainError, setDomainError] = useState<string | null>(null);

  // Step 4: Personal Local Key
  const [personalPassphrase, setPersonalPassphrase] = useState("");
  const [confirmPersonalPassphrase, setConfirmPersonalPassphrase] = useState("");
  const [personalKeyGenerated, setPersonalKeyGenerated] = useState(false);
  const [personalKeyFingerprint, setPersonalKeyFingerprint] = useState("");
  const [personalKeyError, setPersonalKeyError] = useState<string | null>(null);

  // Step 5: Master Recovery Key & Challenge
  const [recoveryPassphrase, setRecoveryPassphrase] = useState("");
  const [confirmRecoveryPassphrase, setConfirmRecoveryPassphrase] = useState("");
  const [recoveryDownloaded, setRecoveryDownloaded] = useState(false);
  const [recoveryFingerprint, setRecoveryFingerprint] = useState("");
  const [recoveryPublicKeyArmored, setRecoveryPublicKeyArmored] = useState("");
  const [recoveryPrivateKeyArmored, setRecoveryPrivateKeyArmored] = useState("");
  const [testPassphrase, setTestPassphrase] = useState("");
  const [recoveryChallengePassed, setRecoveryChallengePassed] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  // Step 6: Program Defenders
  const [defendersConfirmed, setDefendersConfirmed] = useState(false);

  // Step 7: GitHub. Saved by its own form, and it may be left for later.
  const [githubConnected, setGithubConnected] = useState(false);

  // Step 8: Sign & Activate
  /** What researchers will see (G-15). Asked on the last step, so it is saved together with opening the program. */
  const [programDetails, setProgramDetails] = useState<ProgramDetails>({ name: "", contactEmail: "", inScope: "", outOfScope: "" });
  const [activating, setActivating] = useState(false);
  const [activationError, setActivationError] = useState<string | null>(null);
  const [activatedSuccess, setActivatedSuccess] = useState(false);

  // Load user profile & memberships
  useEffect(() => {
    let cancelled = false;
    async function loadData() {
      setLoadError(null);
      try {
        const res = await fetch("/api/auth/me", { credentials: "include" });
        if (cancelled) return;
        if (res.status === 401 || res.status === 403) {
          window.location.href = "/auth/login";
          return;
        }
        if (!res.ok) {
          setLoadError("We could not load your workspace setup right now. Try again in a moment.");
          setLoading(false);
          return;
        }
        const data = await res.json();
        setUser(data.user);
        const orgs: Membership[] = data.memberships || [];
        setMemberships(orgs);

        let current: Membership | undefined;
        if (slugParam) {
          current = orgs.find((o) => o.organizationSlug === slugParam);
        }
        if (!current && orgs.length > 0) {
          current = orgs[0];
        }

        if (current) {
          setActiveOrg(current);
          // Leaving or finishing setup opens this workspace, also when the person was in another one before.
          if (data.user?.id) window.localStorage.setItem(`bbt_active_org_${data.user.id}`, current.organizationId);
          setOrgName(current.organizationName);
          setOrgSlug(current.organizationSlug);
          if (current.domain) {
            const cleanDomain = current.domain.replace(/^https?:\/\//, "").replace(/\/+$/, "");
            setDomainInput(cleanDomain);
          } else {
            setDomainInput("");
          }
          if (current.domainVerified) {
            setDomainVerified(true);
            setDomainCheckedTime("Checked earlier");
          }
          if (current.organizationName && current.organizationSlug) {
            setStep1Completed(true);
          }
          if (data.user?.mfaEnabled) {
            setMfaVerified(true);
          }
          const highestUnlocked = !current.organizationName
            ? 1
            : !data.user?.mfaEnabled
            ? 2
            : !current.domainVerified
            ? 3
            : 8;
          setMaxUnlockedStep((prev) => Math.max(prev, highestUnlocked));

          const stepParam = searchParams.get("step");
          if (stepParam) {
            const parsed = parseInt(stepParam, 10);
            if (!isNaN(parsed) && parsed >= 1 && parsed <= 8) {
              setActiveStep(Math.min(parsed, highestUnlocked));
            }
          } else {
            // Two-step sign-in is usually set up while creating the workspace, so start at the first open step.
            setActiveStep(data.user?.mfaEnabled ? Math.min(highestUnlocked, 3) : 1);
          }
        }
        setLoading(false);
      } catch {
        if (!cancelled) {
          setLoadError("Could not reach the server. Check your connection and try again.");
          setLoading(false);
        }
      }
    }

    loadData();
    return () => {
      cancelled = true;
    };
  }, [slugParam, reloadNonce]);

  // Ensure a unique TOTP secret exists whenever entering Step 2 without overwriting an active setup
  useEffect(() => {
    if (activeStep === 2 && !mfaSecret && !mfaVerified) {
      let cancelled = false;
      queueMicrotask(() => {
        if (!cancelled) {
          setMfaSecret(generateTotpSecret());
        }
      });
      return () => {
        cancelled = true;
      };
    }
  }, [activeStep, mfaSecret, mfaVerified]);

  // Generate scannable RFC 6238 TOTP QR code data URL
  useEffect(() => {
    if (mfaSecret) {
      const issuer = BRAND;
      const account = user?.email || "owner@example.com";
      const otpauthUri = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(
        account
      )}?secret=${mfaSecret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

      QRCode.toDataURL(otpauthUri, {
        width: 220,
        margin: 2,
        color: {
          dark: "#17263D",
          light: "#FFFFFF",
        },
        errorCorrectionLevel: "M",
      })
        .then((url) => setQrCodeDataUrl(url))
        .catch((err) => console.error("QR Code generation error:", err));
    }
  }, [mfaSecret, user?.email]);

  // The record to publish depends on the workspace and the domain, exactly as the server computes it.
  const [dnsRecord, setDnsRecord] = useState({ name: "", value: "" });
  const organizationId = activeOrg?.organizationId;
  useEffect(() => {
    if (!organizationId || !domainInput.trim()) return;
    let cancelled = false;
    void domainChallenge(organizationId, domainInput).then((record) => {
      if (!cancelled) setDnsRecord(record);
    });
    return () => {
      cancelled = true;
    };
  }, [organizationId, domainInput]);

  // Step completion checker
  const isStepCompleted = (stepId: number): boolean => {
    switch (stepId) {
      case 1:
        return step1Completed;
      case 2:
        return mfaVerified;
      case 3:
        return domainVerified;
      case 4:
        return personalKeyGenerated;
      case 5:
        return recoveryChallengePassed;
      case 6:
        return defendersConfirmed;
      case 7:
        return githubConnected;
      case 8:
        return activatedSuccess;
      default:
        return false;
    }
  };

  // Step 1: Save Workspace
  const handleSaveStep1 = () => {
    setStep1Error(null);
    if (!orgName.trim() || !orgSlug.trim()) {
      setStep1Error("This workspace has no name or address yet.");
      return;
    }
    if (!mfaSecret && !mfaVerified) {
      setMfaSecret(generateTotpSecret());
    }
    setStep1Completed(true);
    setMaxUnlockedStep((prev) => Math.max(prev, 2));
    setActiveStep(2);
  };

  // Step 2: Verify MFA (real RFC 6238 TOTP check against generated secret)
  const handleVerifyMfa = async () => {
    setMfaError(null);
    const cleanCode = mfaCode.replace(/\s+/g, "");
    if (mfaVerified && !cleanCode) {
      const nextStep = domainVerified ? 4 : 3;
      setMaxUnlockedStep((prev) => Math.max(prev, nextStep));
      setActiveStep(nextStep);
      return;
    }
    if (!/^\d{6}$/.test(cleanCode)) {
      setMfaError("Enter the 6-digit code from your authenticator app.");
      return;
    }
    const isValid = await verifyTotpClient(mfaSecret, cleanCode);
    if (!isValid) {
      setMfaError("Invalid authenticator code. Enter the one your app shows now.");
      return;
    }
    try {
      const enrollRes = await fetch("/api/auth/enroll-totp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          totpSecret: mfaSecret,
          totpCode: cleanCode,
        }),
      });
      if (!enrollRes.ok) {
        const errData = await enrollRes.json().catch(() => ({}));
        setMfaError(errData.message || "Two-step sign-in was not saved. Wait for a new code and try again.");
        return;
      }
    } catch {
      setMfaError("We could not reach the server, so two-step sign-in was not saved. Try again.");
      return;
    }
    setMfaVerified(true);
    setMfaCode("");
    const nextStep = domainVerified ? 4 : 3;
    setMaxUnlockedStep((prev) => Math.max(prev, nextStep));
    setActiveStep(nextStep);
  };

  // Step 3: Domain Verification
  const handleVerifyDomain = async () => {
    if (!activeOrg) return;
    setDomainError(null);
    setDomainVerifying(true);

    try {
      const res = await fetch("/api/auth/verify-domain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          organizationId: activeOrg.organizationId,
          domain: domainInput.trim(),
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || "The record was not found.");
      }

      setDomainVerified(true);
      setDomainCheckedTime("Just now");
      setMaxUnlockedStep((prev) => Math.max(prev, 4));
      setActiveStep(4);
    } catch (err: unknown) {
      setDomainError(err instanceof Error ? err.message : "The record was not found.");
    } finally {
      setDomainVerifying(false);
    }
  };

  // Step 4: Personal Local Key (RFC 9580 v6 Curve25519 + Argon2id S2K + UserKey Registration)
  const handleGeneratePersonalKey = async () => {
    setPersonalKeyError(null);
    if (!personalPassphrase || personalPassphrase.length < 12) {
      setPersonalKeyError("Use at least 12 characters.");
      return;
    }
    if (personalPassphrase !== confirmPersonalPassphrase) {
      setPersonalKeyError("The two passphrases do not match.");
      return;
    }

    try {
      const kp = await generateOpenPgpV6Keypair({
        name: user?.fullName || "Workspace Owner",
        email: user?.email || "owner@example.com",
        passphrase: personalPassphrase,
      });

      // Register public key in USER_KEY table via POST /api/v1/keys (FR-3.1)
      const regRes = await fetch("/api/v1/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          publicKeyArmor: kp.publicKeyArmored,
          fingerprint: kp.fingerprint,
        }),
      });
      if (!regRes.ok && regRes.status !== 409) {
        const errData = await regRes.json().catch(() => ({}));
        throw new Error(errData.message || "Your public key was not saved.");
      }

      setPersonalKeyFingerprint(kp.fingerprint);

      const keyPayload = {
        version: 1,
        format: "openpgp-v6-secret-key",
        user_id: user?.id || null,
        key_fingerprint: kp.fingerprint,
        created_at: kp.createdAt,
        armored_private_key: kp.privateKeyArmored,
        armored_public_key: kp.publicKeyArmored,
      };

      const blob = new Blob([JSON.stringify(keyPayload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = ".bbt-user-keys.json";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      // Keep the passphrase-protected key in this browser too, so reports open here without importing the file.
      if (user?.id) {
        await saveEncryptedKey({
          fingerprint: kp.fingerprint,
          userId: user.id,
          label: "Key made during setup",
          publicKeyArmored: kp.publicKeyArmored,
          privateKeyArmored: kp.privateKeyArmored,
          createdAt: kp.createdAt,
        }).catch(() => {
          // Storage can be blocked (private windows). The downloaded file still works.
        });
      }

      setPersonalKeyGenerated(true);
      setMaxUnlockedStep((prev) => Math.max(prev, 5));
      setActiveStep(5);
    } catch (err: unknown) {
      setPersonalKeyError(err instanceof Error ? err.message : "Your key was not created. Try again.");
    }
  };

  // Step 5: Master Recovery Key (RFC 9580 v6 Curve25519 + Real Cryptographic Decryption Challenge)
  const handleDownloadRecoveryKey = async () => {
    setRecoveryError(null);
    if (!recoveryPassphrase || recoveryPassphrase.length < 12) {
      setRecoveryError("Use at least 12 characters.");
      return;
    }
    if (recoveryPassphrase !== confirmRecoveryPassphrase) {
      setRecoveryError("The two passphrases do not match.");
      return;
    }
    if (personalPassphrase && recoveryPassphrase === personalPassphrase) {
      setRecoveryError(
        "This must be different from your key passphrase. Otherwise losing one loses both.",
      );
      return;
    }

    try {
      const kp = await generateOpenPgpV6Keypair({
        name: `${activeOrg?.organizationName || "Organization"} Master Recovery Key`,
        email: `recovery@${domainInput.trim() || "example.com"}`,
        passphrase: recoveryPassphrase,
      });

      setRecoveryFingerprint(kp.fingerprint);
      setRecoveryPublicKeyArmored(kp.publicKeyArmored);
      setRecoveryPrivateKeyArmored(kp.privateKeyArmored);

      const blob = new Blob([kp.privateKeyArmored], { type: "application/pgp-keys" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "org-recovery-key.asc";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setRecoveryDownloaded(true);
    } catch (err: unknown) {
      setRecoveryError(err instanceof Error ? err.message : "The recovery key was not created. Try again.");
    }
  };

  const handleRunRecoveryTest = async () => {
    setRecoveryError(null);
    if (!recoveryDownloaded || !recoveryPublicKeyArmored || !recoveryPrivateKeyArmored) {
      setRecoveryError("Download the recovery key first.");
      return;
    }
    if (!testPassphrase) {
      setRecoveryError("Enter the recovery passphrase to test the key.");
      return;
    }

    const ok = await runRecoveryKeyDecryptionChallenge({
      publicKeyArmored: recoveryPublicKeyArmored,
      privateKeyArmored: recoveryPrivateKeyArmored,
      passphrase: testPassphrase,
    });
    if (!ok) {
      setRecoveryError("That passphrase does not open the recovery key. Try again, or download a new one.");
      return;
    }

    // Best-effort memory hygiene: clear offline private key from React state after challenge passes (FR-3.6)
    setRecoveryPrivateKeyArmored("");
    setRecoveryChallengePassed(true);
    setMaxUnlockedStep((prev) => Math.max(prev, 6));
    setActiveStep(6);
  };

  // Step 6: Defenders
  const handleConfirmDefenders = () => {
    setDefendersConfirmed(true);
    setMaxUnlockedStep((prev) => Math.max(prev, 7));
    setActiveStep(7);
  };

  // Step 8: Sign & Activate
  const handleSignAndActivate = async () => {
    if (!activeOrg) return;
    setActivationError(null);
    const contact = programDetails.contactEmail.trim();
    if (contact && !/^\S+@\S+\.\S+$/.test(contact)) return setActivationError("The contact address is not a valid email.");
    setActivating(true);

    try {
      const res = await fetch("/api/auth/complete-onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          organizationId: activeOrg.organizationId,
          domain: domainInput.trim() || undefined,
          ...(programDetails.name.trim() ? { programName: programDetails.name.trim() } : {}),
          ...(programDetails.contactEmail.trim() ? { contactEmail: programDetails.contactEmail.trim() } : {}),
          ...(programDetails.inScope.trim() ? { inScope: scopeLines(programDetails.inScope) } : {}),
          ...(programDetails.outOfScope.trim() ? { outOfScope: scopeLines(programDetails.outOfScope) } : {}),
          ...(recoveryPublicKeyArmored ? { recoveryPublicKey: recoveryPublicKeyArmored } : {}),
          ...(!mfaVerified && mfaSecret && mfaCode.replace(/\s+/g, "").length === 6
            ? {
                totpSecret: mfaSecret,
                totpCode: mfaCode.replace(/\s+/g, ""),
              }
            : {}),
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || "Setup was not finished.");
      }

      setActivatedSuccess(true);
      setTimeout(() => {
        router.push("/workspace");
      }, 1500);
    } catch (err: unknown) {
      setActivationError(err instanceof Error ? err.message : "Setup was not finished. Try again.");
    } finally {
      setActivating(false);
    }
  };

  const dnsTxtRecordName = domainInput.trim() ? dnsRecord.name : "";
  const dnsTxtRecordValue = domainInput.trim() ? dnsRecord.value : "";

  return {
    router,
    searchParams,
    slugParam,
    loading,
    setLoading,
    loadError,
    retryLoad: () => {
      setLoading(true);
      setLoadError(null);
      setReloadNonce((n) => n + 1);
    },
    user,
    setUser,
    setMemberships,
    activeOrg,
    setActiveOrg,
    activeStep,
    setActiveStep,
    maxUnlockedStep,
    setMaxUnlockedStep,
    orgName,
    setOrgName,
    orgSlug,
    setOrgSlug,
    step1Completed,
    setStep1Completed,
    step1Error,
    setStep1Error,
    mfaSecret,
    setMfaSecret,
    qrCodeDataUrl,
    setQrCodeDataUrl,
    mfaCode,
    setMfaCode,
    mfaVerified,
    setMfaVerified,
    mfaError,
    setMfaError,
    domainInput,
    setDomainInput,
    domainVerified,
    setDomainVerified,
    domainVerifying,
    setDomainVerifying,
    domainCheckedTime,
    setDomainCheckedTime,
    domainError,
    setDomainError,
    personalPassphrase,
    setPersonalPassphrase,
    confirmPersonalPassphrase,
    setConfirmPersonalPassphrase,
    personalKeyGenerated,
    setPersonalKeyGenerated,
    personalKeyFingerprint,
    setPersonalKeyFingerprint,
    personalKeyError,
    setPersonalKeyError,
    recoveryPassphrase,
    setRecoveryPassphrase,
    confirmRecoveryPassphrase,
    setConfirmRecoveryPassphrase,
    recoveryDownloaded,
    setRecoveryDownloaded,
    recoveryFingerprint,
    setRecoveryFingerprint,
    recoveryPublicKeyArmored,
    setRecoveryPublicKeyArmored,
    recoveryPrivateKeyArmored,
    setRecoveryPrivateKeyArmored,
    testPassphrase,
    setTestPassphrase,
    recoveryChallengePassed,
    setRecoveryChallengePassed,
    recoveryError,
    setRecoveryError,
    defendersConfirmed,
    setDefendersConfirmed,
    programDetails,
    setProgramDetails,
    githubConnected,
    setGithubConnected,
    activating,
    setActivating,
    activationError,
    setActivationError,
    activatedSuccess,
    setActivatedSuccess,
    isStepCompleted,
    handleSaveStep1,
    handleVerifyMfa,
    handleVerifyDomain,
    handleGeneratePersonalKey,
    handleDownloadRecoveryKey,
    handleRunRecoveryTest,
    handleConfirmDefenders,
    handleSignAndActivate,
    dnsTxtRecordName,
    dnsTxtRecordValue,
  };
}

export type OnboardingFlow = ReturnType<typeof useOnboardingFlow>;
