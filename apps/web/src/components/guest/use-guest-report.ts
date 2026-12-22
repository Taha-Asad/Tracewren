"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useKeySession } from "@/components/workspace/key-session";
import { readApiError } from "@/lib/api-client";
import { sealAndUploadFile, type SealedFile } from "@/lib/attachments-client";
import { listEncryptedKeys } from "@/lib/key-vault";
import { loadKeyring } from "@/lib/keyring";
import { computeUtf8Sha256Hex, createGuestRecoveryPackage, decryptGuestCredentialsArmored, generateGuestNonceHex, signatureHeader, signGuestPopPayload, unlockPrivateKeyArmored, type GuestMutationAction } from "@/lib/openpgp-v6";
import { downloadTextFile } from "@/lib/settings-api";
import { DONE_WORDS, prepareAction, type ActionInput, type ResearcherAction, type ResearcherReport } from "./researcher-report";

const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const PROOF_MS = 4 * 60 * 1000;
export const REFRESH_MS = 60_000;

const reason = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

/** A guest's session with one report (FR-1.6a-f): private link, key from this browser, local reading, signed answers. */
export function useGuestReport() {
  const params = useParams<{ id: string }>();
  const reportId = typeof params?.id === "string" ? params.id : "";
  const key = useKeySession();
  const base = `/api/v1/reports/${encodeURIComponent(reportId)}`;

  const [accessToken, setAccessToken] = useState("");
  const [privateKeyArmored, setPrivateKeyArmored] = useState("");
  const [report, setReport] = useState<ResearcherReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  const read = useCallback(async (token: string): Promise<ResearcherReport> => {
    const res = await fetch(`${base}/guest`, { method: "GET", headers: { "X-Guest-Token": token.trim() } });
    if (!res.ok) throw new Error(await readApiError(res, "The report could not be opened"));
    return (await res.json()) as ResearcherReport;
  }, [base]);

  const loadReport = useCallback(async (token: string) => {
    if (!reportId || !token.trim()) return;
    setLoading(true);
    setError(null);
    try {
      setReport(await read(token));
    } catch (err) {
      setError(reason(err, "The report could not be opened."));
    } finally {
      setLoading(false);
    }
  }, [reportId, read]);

  // FR-1.6a / FR-1.6b: take #token= from the address, scrub it at once with history.replaceState, and load the
  // guest's locked private key from IndexedDB. Nothing goes to sessionStorage.
  useEffect(() => {
    if (typeof window === "undefined" || !reportId) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const hash = window.location.hash.replace(/^#/, "");
      const token = new URLSearchParams(hash).get("token")?.trim() ?? "";
      // FR-1.6d: scrub to the bare pathname (no fragment, no query) before anything else runs.
      if (hash) window.history.replaceState(null, "", window.location.pathname);
      if (token) {
        setAccessToken(token);
        void loadReport(token).finally(() => setReady(true));
      } else {
        setReady(true);
      }
      void listEncryptedKeys(`guest:${reportId}`)
        .then((records) => { if (!cancelled && records[0]?.privateKeyArmored) setPrivateKeyArmored(records[0].privateKeyArmored); })
        .catch(() => undefined); // IndexedDB may be blocked; the key can still be pasted.
    });
    return () => { cancelled = true; };
  }, [reportId, loadReport]);

  // The live stream needs an account, so a guest's page looks again once a minute. A miss keeps what is shown.
  const shown = report !== null;
  useEffect(() => {
    if (!shown || !accessToken) return;
    const id = setInterval(() => {
      if (document.visibilityState !== "hidden") void read(accessToken).then(setReport, () => undefined);
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [shown, accessToken, read]);

  /** Signs one request with the report's own key: what it does, to which version, once, for a few minutes. */
  const prove = async (action: GuestMutationAction, payloadSha256: string, stateVersion: number, remediationRecordId: string | null = null) => {
    const now = Date.now();
    const proof = { stateVersion, payloadSha256, nonce: generateGuestNonceHex(), issuedAt: new Date(now).toISOString(), expiresAt: new Date(now + PROOF_MS).toISOString() };
    const { detachedSignatureArmor } = await key.withKey((k) => signGuestPopPayload({ privateKeyArmored: k, passphrase: "", payload: { reportId, action, remediationRecordId, ...proof } }));
    return { proof, headers: { "Content-Type": "application/json", "X-Guest-Signature": signatureHeader(detachedSignatureArmor) } };
  };
  const keyring = () => loadKeyring(`${base}/guest/keyring`, { "X-Guest-Token": accessToken.trim() });

  const attempt = async (task: () => Promise<string>, fallback: string): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await task());
      return true;
    } catch (err) {
      setError(reason(err, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const act = (action: ResearcherAction, input: ActionInput = {}) => attempt(async () => {
    if (!report) throw new Error("Open the report first.");
    if (!key.unlocked) throw new Error("Unlock the report first. Your answer is signed with your key.");
    const { payloadSha256, ...body } = await prepareAction(report, keyring, input);
    const { proof, headers } = await prove(action, payloadSha256 ?? EMPTY_SHA256, report.stateVersion, input.remediationRecordId ?? null);
    const res = await fetch(`${base}/guest/mutate`, { method: "POST", headers: { ...headers, "X-Guest-Token": accessToken.trim() }, body: JSON.stringify({ action, remediationRecordId: input.remediationRecordId, ...body, ...proof }) });
    if (!res.ok) throw new Error(await readApiError(res, "It was not accepted"));
    await loadReport(accessToken);
    return DONE_WORDS[action];
  }, "It was not sent. Try again.");

  /** FR-1.6e: replacing the link needs the signature only, so it works even when the old link is lost. */
  /** The passphrase is tried first: once the server replaces the link, the old one and its recovery file are dead. */
  const rotateLink = (passphrase: string) => attempt(async () => {
    if (!key.unlocked) throw new Error("Unlock the report first.");
    const { fingerprint } = await unlockPrivateKeyArmored({ privateKeyArmored, passphrase }).catch(() => { throw new Error("That is not the passphrase of your recovery file. Nothing was changed."); });
    const { proof, headers } = await prove("ROTATE_GUEST_TOKEN", EMPTY_SHA256, report?.stateVersion ?? 1);
    const res = await fetch(`${base}/guest-token/rotate`, { method: "POST", headers, body: JSON.stringify(proof) });
    if (!res.ok) throw new Error(await readApiError(res, "Your private link was not replaced"));
    const { encryptedGuestCredentialsArmored: armoredCredentials } = (await res.json()) as { encryptedGuestCredentialsArmored: string };
    const rotated = await key.withKey((k) => decryptGuestCredentialsArmored({ armoredCredentials, privateKeyArmored: k, passphrase: "" }));
    setAccessToken(rotated.access_token);
    const file = await createGuestRecoveryPackage({ reportId: rotated.report_id, guestActorId: rotated.guest_actor_id, keyFingerprint: fingerprint, accessToken: rotated.access_token, privateKeyArmored, passphrase });
    downloadTextFile(`.bbt-recovery-${reportId.slice(0, 8)}-new.json`, JSON.stringify(file, null, 2));
    await loadReport(rotated.access_token);
    return "Your old link and recovery file no longer work. We downloaded a new recovery file. Keep that one.";
  }, "Your private link was not replaced.");

  const token = useRef(accessToken);
  useEffect(() => { token.current = accessToken; }, [accessToken]);
  const listFiles = useCallback(async (): Promise<SealedFile[]> => {
    const res = await fetch(`${base}/guest/attachments`, { headers: { "X-Guest-Token": token.current.trim() } });
    if (!res.ok) throw new Error(await readApiError(res, "The files could not be listed"));
    return (await res.json()) as SealedFile[];
  }, [base]);

  const addFile = async (file: File) => {
    if (!report?.guestPublicKey) throw new Error("Open the report first.");
    if (!key.unlocked) throw new Error("Unlock the report first. A file is signed with your key.");
    const { publicKeys } = await keyring();
    const send = async (step: "reserve" | "commit", action: GuestMutationAction, sha256: string, body: object) => {
      const { proof: { payloadSha256: _signed, ...proof }, headers } = await prove(action, sha256, report.stateVersion);
      return fetch(`${base}/guest/attachments/${step}`, { method: "POST", headers: { ...headers, "X-Guest-Token": accessToken.trim() }, body: JSON.stringify({ ...body, ...proof }) });
    };
    await sealAndUploadFile({
      reserve: (body) => send("reserve", "RESERVE_ATTACHMENT", body.ciphertextSha256, body),
      commit: async (body) => send("commit", "COMMIT_ATTACHMENT", await computeUtf8Sha256Hex(`${body.reservationId}\n${body.originalFilenameCiphertext}\n${body.encryptedFileKeyPacket}`), body),
    }, file, [...publicKeys, report.guestPublicKey]);
  };

  return { reportId, ready, loading, accessToken, setAccessToken, privateKeyArmored, setPrivateKeyArmored, report, error, notice, busy, loadReport, act, rotateLink, listFiles, addFile };
}
