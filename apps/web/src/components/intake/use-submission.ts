"use client";

import { useEffect, useRef, useState } from "react";
import { createGuestRecoveryPackage, decryptGuestCredentialsArmored, encryptForRecipients, generateOpenPgpV6Keypair, parseProgramKeyringArmor } from "@/lib/openpgp-v6";
import { openProgram } from "@/lib/open-program";
import { ownTeam } from "@/lib/own-team";
import type { Membership } from "@/components/workspace/types";
import type { PublicProgram } from "@/lib/public-programs";
import { useSignedInResearcher } from "@/lib/signed-in-researcher";

export type SeverityChoice = "Critical" | "High" | "Medium" | "Low";

/** A sensible starting vector per level. The reporter can replace it, and the team sets the final score. */
export const SEVERITY_DEFAULT_VECTORS: Record<SeverityChoice, string> = {
  Critical: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H",
  High: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N",
  Medium: "CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N",
  Low: "CVSS:3.1/AV:L/AC:H/PR:L/UI:R/S:U/C:L/I:N/A:N",
};

export function downloadJson(file: { name: string; text: string }) {
  const url = URL.createObjectURL(new Blob([file.text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Seals a report in the browser and sends it (UC-01, FR-1.6, FR-3.5a). Moved out of the program page unchanged in
 * order and content: keyring, single-use session, guest key, encryption, idempotent send, recovery package.
 */
export function useSubmission(slug: string) {
  const [program, setProgram] = useState<PublicProgram | null>(null);
  const [keyringPath, setKeyringPath] = useState("");
  /** Set when the visitor belongs to the organization behind the program: the server would refuse their report. */
  const [team, setTeam] = useState<Membership | null>(null);
  const [loading, setLoading] = useState(true);

  // UC-01: signed-in researchers submit with their registered key; everyone else uses the guest branch.
  const researcher = useSignedInResearcher();
  const signedIn = researcher.status === "ready" || researcher.status === "no-key";

  const [reporterName, setReporterName] = useState("");
  const [reporterEmail, setReporterEmail] = useState("");
  const [targetAsset, setTargetAsset] = useState("");
  const [operationalLabel, setOperationalLabel] = useState("AUTHENTICATION_BYPASS");
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState<SeverityChoice>("High");
  const [cvssVector, setCvssVector] = useState(SEVERITY_DEFAULT_VECTORS.High);
  const [summary, setSummary] = useState("");
  const [recoveryPassphrase, setRecoveryPassphrase] = useState("");
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "";
  const [turnstileToken, setTurnstileToken] = useState(turnstileSiteKey ? "" : "XXXX.DUMMY.TOKEN.XXXX");
  const [turnstileResetCounter, setTurnstileResetCounter] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [stage, setStage] = useState<"keys" | "sealing" | "sending">("keys");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  /** Where a signed-in researcher finds the report they just sent. */
  const [reportPath, setReportPath] = useState("/hunter/reports");
  const [recoveryFile, setRecoveryFile] = useState<{ name: string; text: string } | null>(null);
  const [hasPendingRetry, setHasPendingRetry] = useState(false);

  // Retain exact in-flight submission request + ephemeral private key for idempotent retries (FR-3.5a / FR-1.6b)
  const pendingSubmissionRef = useRef<{
    formFingerprint: string;
    requestBodyJson: string;
    guestPrivateKeyArmored: string;
    guestFingerprint: string;
    passphrase: string;
  } | null>(null);

  useEffect(() => {
    if (!slug) return;
    let live = true;
    void openProgram(slug).then(async (found) => {
      const own = found && (await ownTeam(found.program.organizationId));
      if (!live) return;
      setTeam(own);
      if (found) {
        setProgram(found.program);
        setKeyringPath(found.keyringPath);
        if (found.program.inScope?.length === 1) setTargetAsset(found.program.inScope[0]);
      }
      setLoading(false);
    });
    return () => { live = false; };
  }, [slug]);

  const chooseSeverity = (sev: SeverityChoice) => {
    setSeverity(sev);
    setCvssVector(SEVERITY_DEFAULT_VECTORS[sev]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!program) return;
    setErrorMsg(null);

    if (!targetAsset.trim()) {
      setErrorMsg("Say which system is affected.");
      return;
    }
    if (!title.trim() || !summary.trim()) {
      setErrorMsg("Add a title and the steps to reproduce it.");
      return;
    }
    if (researcher.status === "loading") return;
    if (researcher.status === "no-key") {
      setErrorMsg(
        "Your account has no active encryption key. Add one in Settings, then send again.",
      );
      return;
    }
    if (!signedIn && (!recoveryPassphrase || recoveryPassphrase.length < 12)) {
      setErrorMsg(
        "Choose a recovery passphrase of at least 12 characters. It protects your way back to this report.",
      );
      return;
    }
    const formFingerprint = JSON.stringify({
      programId: program.id,
      title: title.trim(),
      summary: summary.trim(),
      assetScope:
        targetAsset.trim(),
      operationalLabel,
      cvssVector: cvssVector.trim(),
      reporterName: reporterName.trim(),
      reporterEmail: reporterEmail.trim(),
      recoveryPassphrase,
    });

    const reusablePending =
      pendingSubmissionRef.current &&
      pendingSubmissionRef.current.formFingerprint === formFingerprint
        ? pendingSubmissionRef.current
        : null;

    if (!reusablePending && !turnstileToken.trim()) {
      setErrorMsg(
        "Finish the check that you are a person, then send.",
      );
      return;
    }

    setSubmitting(true);
    setStage("keys");
    try {
      let activeAttempt = reusablePending;

      if (!activeAttempt) {
        // 1. Fetch authoritative program OpenPGP v6 public keyring (Recovery Key + Active Defenders)
        const keyringRes = await fetch(keyringPath, { credentials: "include" });
        if (!keyringRes.ok) {
          const errData = await keyringRes.json().catch(() => ({}));
          throw new Error(
            errData.message || "This program’s keys could not be loaded, so nothing can be sealed to it.",
          );
        }
        const { publicKeys: programKeys, recipientSetVersion: keyringVersion } =
          parseProgramKeyringArmor(await keyringRes.text());
        if (programKeys.length === 0) {
          throw new Error(
            "This program has no active key, so nobody could open your report. Nothing was sent.",
          );
        }

        // 2. Mint single-use Turnstile-backed SubmissionSession (FR-3.5a / BYP-003)
        const sessionRes = await fetch("/api/v1/submission-sessions", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            organizationId: program.organizationId,
            programId: program.id,
            turnstileToken: turnstileToken.trim(),
          }),
        });
        if (!sessionRes.ok) {
          const errData = await sessionRes.json().catch(() => ({}));
          setTurnstileResetCounter((c) => c + 1);
          throw new Error(
            errData.message ||
              "The check that you are a person did not pass. Try it again.",
          );
        }
        const sessionData = await sessionRes.json();
        const recipientSetVersion =
          sessionData.recipientSetVersion ?? keyringVersion ?? 1;

        // 3. Generate ephemeral RFC 9580 v6 guest keypair & encrypt Class B title + body in browser
        // The guest public key is sent to the server in clear, so its user ID must not carry the
        // reporter's name or email (those travel only inside the encrypted payload below).
        // A signed-in researcher encrypts to their registered key instead and needs no recovery file.
        const guestKp =
          researcher.status === "ready"
            ? null
            : await generateOpenPgpV6Keypair({
                name: "BugBountyTracker guest",
                email: "guest@anon.invalid",
                passphrase: recoveryPassphrase,
              });
        const researcherKey =
          researcher.status === "ready"
            ? researcher.publicKeyArmor
            : guestKp!.publicKeyArmored;
        const allRecipients = [...programKeys, researcherKey];
        setStage("sealing");
        const encryptedTitle = await encryptForRecipients({
          plaintext: title.trim(),
          recipientPublicKeysArmored: allRecipients,
        });
        const encryptedBody = await encryptForRecipients({
          plaintext: JSON.stringify({
            summary: summary.trim(),
            reporterHandle: reporterName.trim() || "Anonymous Researcher",
            reporterContact: reporterEmail.trim() || null,
          }),
          recipientPublicKeysArmored: allRecipients,
        });

        activeAttempt = {
          formFingerprint,
          requestBodyJson: JSON.stringify({
            organizationId: program.organizationId,
            programId: program.id,
            submissionSessionToken: sessionData.sessionToken,
            recipientSetVersion,
            assetScope:
              targetAsset.trim(),
            operationalLabel,
            titleCiphertext: encryptedTitle.armored,
            encryptedPayload: encryptedBody.armored,
            payloadBodySha256: encryptedBody.seipdv2BodySha256,
            cvssVector: cvssVector.trim() || undefined,
            guestPublicKey: guestKp?.publicKeyArmored,
          }),
          guestPrivateKeyArmored: guestKp?.privateKeyArmored ?? "",
          guestFingerprint: guestKp?.fingerprint ?? "",
          passphrase: recoveryPassphrase,
        };
        pendingSubmissionRef.current = activeAttempt;
      }

      setStage("sending");
      // 4. Submit (or idempotently retry exact) ciphertext payload to POST /api/reports/submit
      const res = await fetch("/api/reports/submit", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: activeAttempt.requestBodyJson,
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        // Only clear pending request on definitive client-side rejections (not 429/5xx ambiguous failures)
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          pendingSubmissionRef.current = null;
          setHasPendingRetry(false);
          setTurnstileResetCounter((c) => c + 1);
        } else {
          setHasPendingRetry(true);
        }
        throw new Error(
          errData.message ||
            "The report was not accepted.",
        );
      }

      const data = await res.json();
      const reportId = data?.report?.id || "SUBMITTED";
      setSubmittedId(data?.report?.displayId || reportId);
      setReportPath(`/hunter/reports/${encodeURIComponent(reportId)}`);

      // 5. Decrypt encryptedGuestCredentialsArmored in memory using retained ephemeral key & download .bbt-recovery.json
      if (
        data?.encryptedGuestCredentialsArmored &&
        activeAttempt.guestPrivateKeyArmored
      ) {
        const creds = await decryptGuestCredentialsArmored({
          armoredCredentials: data.encryptedGuestCredentialsArmored,
          privateKeyArmored: activeAttempt.guestPrivateKeyArmored,
          passphrase: activeAttempt.passphrase,
        });
        const recoveryPkg = await createGuestRecoveryPackage({
          reportId: creds.report_id,
          guestActorId: creds.guest_actor_id,
          keyFingerprint: activeAttempt.guestFingerprint,
          accessToken: creds.access_token,
          privateKeyArmored: activeAttempt.guestPrivateKeyArmored,
          passphrase: activeAttempt.passphrase,
        });
        const file = { name: `.bbt-recovery-${reportId.slice(0, 8)}.json`, text: JSON.stringify(recoveryPkg, null, 2) };
        downloadJson(file);
        setRecoveryFile(file);
      }

      // Clear retained in-flight attempt & private key reference after confirmed completion
      pendingSubmissionRef.current = null;
      setHasPendingRetry(false);
      setTitle("");
      setSummary("");
      setRecoveryPassphrase("");
      setTurnstileResetCounter((c) => c + 1);
    } catch (err: unknown) {
      if (pendingSubmissionRef.current) {
        setHasPendingRetry(true);
      }
      setErrorMsg(err instanceof Error ? err.message : "The report was not sent.");
    } finally {
      setSubmitting(false);
    }
  };

  return {
    team, program, loading, researcher, signedIn,
    reporterName, setReporterName, reporterEmail, setReporterEmail, targetAsset, setTargetAsset,
    operationalLabel, setOperationalLabel, title, setTitle, severity, chooseSeverity, cvssVector, setCvssVector,
    summary, setSummary, recoveryPassphrase, setRecoveryPassphrase,
    turnstileSiteKey, setTurnstileToken, turnstileResetCounter,
    submitting, stage, errorMsg, submittedId, reportPath, recoveryFile, hasPendingRetry, handleSubmit,
  };
}
