import { orgRequest, readApiError, verifyStepUp } from "@/lib/api-client";
import { generateOpenPgpV6Keypair } from "@/lib/openpgp-v6";

export interface UserKeyRow {
  id: string;
  fingerprint: string;
  isActive: boolean;
  createdAt: string;
  revokedAt: string | null;
}

export interface KeyRevocationResult {
  keyId: string;
  alreadyRevoked: boolean;
  rewrapRequired: boolean;
  organizations: Array<{ organizationId: string; affectedReportIds: string[]; removedRecipients: number }>;
}

export async function listMyKeys(): Promise<UserKeyRow[]> {
  const res = await fetch("/api/v1/keys", { credentials: "include" });
  if (!res.ok) throw new Error(await readApiError(res, "Your keys could not be loaded"));
  const rows = (await res.json()) as unknown;
  return Array.isArray(rows) ? (rows as UserKeyRow[]) : [];
}

/** FR-3.8a (3): revokes one of the caller's keys everywhere. Needs a fresh authenticator code. */
export async function revokeMyKey(keyId: string, totpCode: string): Promise<KeyRevocationResult> {
  await verifyStepUp(totpCode);
  const res = await fetch(`/api/v1/keys/${encodeURIComponent(keyId)}/revoke`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  if (!res.ok) throw new Error(await readApiError(res, "The key could not be revoked"));
  return (await res.json()) as KeyRevocationResult;
}

/**
 * Generates a new personal OpenPGP v6 key in this browser and registers only its public half.
 * The armored private key is returned so the caller can offer it as a download; it never leaves the browser.
 */
export async function createReplacementKey(params: { name: string; email: string; passphrase: string }): Promise<{
  fingerprint: string;
  privateKeyArmored: string;
}> {
  const kp = await generateOpenPgpV6Keypair(params);
  const res = await fetch("/api/v1/keys", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ publicKeyArmor: kp.publicKeyArmored, fingerprint: kp.fingerprint }),
  });
  if (!res.ok) throw new Error(await readApiError(res, "The new key could not be registered"));
  return { fingerprint: kp.fingerprint, privateKeyArmored: kp.privateKeyArmored };
}

export interface RecoveryRotationOutcome {
  programId: string;
  programName: string;
  ok: boolean;
  recipientSetVersion?: number;
  error?: string;
}

/**
 * FR-3.8c: installs a new offline recovery public key on each program (owner + step-up). Programs are
 * rotated one by one; the outcome of each is reported so a partial failure is visible and can be retried.
 */
export async function rotateRecoveryKey(params: {
  organizationId: string;
  programs: Array<{ id: string; name: string }>;
  publicKeyArmored: string;
  fingerprint: string;
  totpCode: string;
}): Promise<RecoveryRotationOutcome[]> {
  await verifyStepUp(params.totpCode);
  const outcomes: RecoveryRotationOutcome[] = [];
  for (const program of params.programs) {
    try {
      const result = await orgRequest<{ recipientSetVersion: number }>(
        params.organizationId,
        `/api/v1/programs/${encodeURIComponent(program.id)}/recovery-key/rotate`,
        { method: "POST", body: { newRecoveryPublicKeyArmor: params.publicKeyArmored, expectedFingerprint: params.fingerprint } },
        "Rotation failed",
      );
      outcomes.push({ programId: program.id, programName: program.name, ok: true, recipientSetVersion: result.recipientSetVersion });
    } catch (err) {
      outcomes.push({ programId: program.id, programName: program.name, ok: false, error: err instanceof Error ? err.message : "Rotation failed" });
    }
  }
  return outcomes;
}

/** Offers text as a file download from browser memory. */
export function downloadTextFile(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
