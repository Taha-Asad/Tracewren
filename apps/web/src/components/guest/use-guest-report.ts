"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  decryptArmoredOpenPgpText,
  decryptGuestCredentialsArmored,
  encryptForRecipients,
  generateGuestNonceHex,
  isArmoredPgpMessage,
  parseProgramKeyringArmor,
  signatureHeader,
  signGuestPopPayload,
} from "@/lib/openpgp-v6";
import { listEncryptedKeys } from "@/lib/key-vault";

export interface GuestDiscussion {
  id: string;
  senderActorType: string;
  lane: string;
  encryptedBody: string;
  createdAt: string;
}

export interface GuestRemediation {
  id: string;
  attemptNo: number;
  status: string;
  commitSha?: string | null;
  deploymentEnv?: string | null;
  deployedVersion?: string | null;
  deployedAt?: string | null;
}

export interface GuestReportPayload {
  id: string;
  displayId?: string | null;
  state: string;
  stateVersion: number;
  program: { slug: string };
  operationalLabel?: string;
  assetScope?: string;
  createdAt?: string;
  guestPublicKey: string;
  cvssScore?: number | null;
  cvssVector?: string | null;
  titleCiphertext: string;
  encryptedPayload: string;
  discussions?: GuestDiscussion[];
  remediations?: GuestRemediation[];
}

const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

const DONE_WORDS = {
  POST_COMMENT: "Sent, sealed and signed.",
  WITHDRAW_REPORT: "The report is withdrawn.",
  VERIFIED_RESEARCHER: "Thank you. The fix is recorded as verified by you.",
  RETEST_FAILED: "Sent. The report went back to the team.",
};

/** A guest's session with one report (FR-1.6a-f): private link, key from this browser, local reading, signed answers. */
export function useGuestReport() {
  const params = useParams<{ id: string }>();
  const reportId = typeof params?.id === "string" ? params.id : "";

  const [accessToken, setAccessToken] = useState("");
  const [privateKeyArmored, setPrivateKeyArmored] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [report, setReport] = useState<GuestReportPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [decryptedTitle, setDecryptedTitle] = useState<string | null>(null);
  const [decryptedBody, setDecryptedBody] = useState<string | null>(null);
  const [decryptedComments, setDecryptedComments] = useState<Record<string, string>>({});

  const [commentText, setCommentText] = useState("");
  const [retestNotes, setRetestNotes] = useState("");
  const [mutating, setMutating] = useState(false);
  const [ready, setReady] = useState(false);

  const loadReport = useCallback(
    async (tokenToUse: string) => {
      if (!reportId || !tokenToUse.trim()) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/v1/reports/${encodeURIComponent(reportId)}/guest`, {
          method: "GET",
          headers: { "X-Guest-Token": tokenToUse.trim() },
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.message || `The report could not be opened (${res.status}).`);
        }
        setReport(data as GuestReportPayload);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "The report could not be opened.");
      } finally {
        setLoading(false);
      }
    },
    [reportId],
  );

  // FR-1.6a / FR-1.6b: Extract #token= from URI fragment, scrub immediately via history.replaceState,
  // and load the guest's Argon2id-protected OpenPGP v6 private key from IndexedDB (zero sessionStorage).
  useEffect(() => {
    if (typeof window === "undefined" || !reportId) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      let initialToken = "";

      const rawHash = window.location.hash || "";
      if (rawHash) {
        const hashParams = new URLSearchParams(rawHash.replace(/^#/, ""));
        const hashToken = hashParams.get("token")?.trim() || "";
        if (hashToken) {
          initialToken = hashToken;
        }
        // FR-1.6d: scrub to the bare pathname (no fragment, no query) before anything else runs.
        window.history.replaceState(null, "", window.location.pathname);
      }

      if (initialToken) {
        setAccessToken(initialToken);
        void loadReport(initialToken).finally(() => setReady(true));
      } else {
        setReady(true);
      }

      void listEncryptedKeys(`guest:${reportId}`)
        .then((records) => {
          if (!cancelled && records.length > 0 && records[0].privateKeyArmored) {
            setPrivateKeyArmored(records[0].privateKeyArmored);
          }
        })
        .catch(() => {
          // IndexedDB may be unavailable in restricted contexts; user can still paste their key manually.
        });
    });
    return () => {
      cancelled = true;
    };
  }, [reportId, loadReport]);

  const handleDecryptAll = async () => {
    if (!report || !privateKeyArmored.trim() || !passphrase) return;
    setError(null);
    try {
      const nextTitle = isArmoredPgpMessage(report.titleCiphertext)
        ? await decryptArmoredOpenPgpText({
            armoredMessage: report.titleCiphertext,
            privateKeyArmored,
            passphrase,
          })
        : report.titleCiphertext;
      const nextBody = isArmoredPgpMessage(report.encryptedPayload)
        ? await decryptArmoredOpenPgpText({
            armoredMessage: report.encryptedPayload,
            privateKeyArmored,
            passphrase,
          })
        : report.encryptedPayload;
      const nextComments: Record<string, string> = {};
      for (const msg of report.discussions ?? []) {
        if (isArmoredPgpMessage(msg.encryptedBody)) {
          nextComments[msg.id] = await decryptArmoredOpenPgpText({
            armoredMessage: msg.encryptedBody,
            privateKeyArmored,
            passphrase,
          });
        }
      }
      setDecryptedTitle(nextTitle);
      setDecryptedBody(nextBody);
      setDecryptedComments(nextComments);
      setStatusMessage("Unlocked on this device.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "That passphrase does not open this key.");
    }
  };

  const executeSignedMutation = async (
    action: "POST_COMMENT" | "WITHDRAW_REPORT" | "VERIFIED_RESEARCHER" | "RETEST_FAILED",
    options?: { plaintextBody?: string; remediationRecordId?: string },
  ) => {
    if (!report) return;
    if (!privateKeyArmored.trim() || !passphrase) {
      setError("Unlock the report with your passphrase first. Your answer is signed with your key.");
      return;
    }
    setMutating(true);
    setError(null);
    setStatusMessage(null);
    try {
      const nonce = generateGuestNonceHex();
      const now = new Date();
      const issuedAt = now.toISOString();
      const expiresAt = new Date(now.getTime() + 4 * 60 * 1000).toISOString();
      let encryptedBody: string | undefined;
      let payloadSha256 = EMPTY_SHA256;
      if (options?.plaintextBody) {
        const keyringResponse = await fetch(`/api/v1/programs/${encodeURIComponent(report.program.slug)}/pgp-key.asc`);
        if (!keyringResponse.ok) throw new Error(`We could not load the team’s current keys (${keyringResponse.status}), so nothing was sent.`);
        const keyring = parseProgramKeyringArmor(await keyringResponse.text());
        if (keyring.recipientSetVersion == null || keyring.publicKeys.length === 0 || !report.guestPublicKey) {
          throw new Error("The team’s keys are not available right now, so nothing was sent.");
        }
        const encrypted = await encryptForRecipients({
          plaintext: options.plaintextBody,
          recipientPublicKeysArmored: [...keyring.publicKeys, report.guestPublicKey],
        });
        encryptedBody = encrypted.armored;
        payloadSha256 = encrypted.seipdv2BodySha256;
      }

      const { detachedSignatureArmor } = await signGuestPopPayload({
        privateKeyArmored,
        passphrase,
        payload: {
          reportId: report.id,
          stateVersion: report.stateVersion,
          action,
          remediationRecordId: options?.remediationRecordId ?? null,
          payloadSha256,
          nonce,
          issuedAt,
          expiresAt,
        },
      });

      const res = await fetch(`/api/v1/reports/${encodeURIComponent(report.id)}/guest/mutate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Guest-Token": accessToken.trim(),
          "X-Guest-Signature": signatureHeader(detachedSignatureArmor),
        },
        body: JSON.stringify({
          action,
          stateVersion: report.stateVersion,
          remediationRecordId: options?.remediationRecordId,
          encryptedBody,
          payloadSha256,
          nonce,
          issuedAt,
          expiresAt,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.message || `It was not accepted (${res.status}).`);
      }
      setCommentText("");
      setRetestNotes("");
      setStatusMessage(DONE_WORDS[action]);
      await loadReport(accessToken);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "It was not sent. Try again.");
    } finally {
      setMutating(false);
    }
  };

  const handleRotateToken = async () => {
    if (!reportId || !privateKeyArmored.trim() || !passphrase) {
      setError("Unlock the report with your passphrase first.");
      return;
    }
    setMutating(true);
    setError(null);
    setStatusMessage(null);
    try {
      const stateVersion = report?.stateVersion ?? 1;
      const nonce = generateGuestNonceHex();
      const now = new Date();
      const issuedAt = now.toISOString();
      const expiresAt = new Date(now.getTime() + 4 * 60 * 1000).toISOString();

      const { detachedSignatureArmor } = await signGuestPopPayload({
        privateKeyArmored,
        passphrase,
        payload: {
          reportId,
          stateVersion,
          action: "ROTATE_GUEST_TOKEN",
          remediationRecordId: null,
          payloadSha256: EMPTY_SHA256,
          nonce,
          issuedAt,
          expiresAt,
        },
      });

      // FR-1.6e: Signature-only rotation — zero bearer token required
      const res = await fetch(`/api/v1/reports/${encodeURIComponent(reportId)}/guest-token/rotate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Guest-Signature": signatureHeader(detachedSignatureArmor),
        },
        body: JSON.stringify({
          stateVersion,
          payloadSha256: EMPTY_SHA256,
          nonce,
          issuedAt,
          expiresAt,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.message || `Your private link was not replaced (${res.status}).`);
      }

      const rotated = await decryptGuestCredentialsArmored({
        armoredCredentials: data.encrypted_guest_credentials_armored,
        privateKeyArmored,
        passphrase,
      });
      setAccessToken(rotated.access_token);
      setStatusMessage("Your old private link no longer works. This tab uses the new one.");
      await loadReport(rotated.access_token);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Your private link was not replaced.");
    } finally {
      setMutating(false);
    }
  };

  const unlocked = decryptedTitle !== null;

  return {
    reportId, ready, accessToken, setAccessToken, privateKeyArmored, setPrivateKeyArmored, passphrase, setPassphrase,
    report, loading, error, statusMessage, decryptedTitle, decryptedBody, decryptedComments, unlocked,
    commentText, setCommentText, retestNotes, setRetestNotes, mutating,
    loadReport, handleDecryptAll, executeSignedMutation, handleRotateToken,
  };
}
