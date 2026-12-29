export type SecurityTxtDashboardStatus = "NOT_PUBLISHED" | "VALID" | "EXPIRING_SOON" | "EXPIRED" | "KEY_REVOKED";

export interface SecurityTxtStatusResponse {
  programId: string;
  slug: string;
  visibility: string;
  published: boolean;
  status: SecurityTxtDashboardStatus;
  daysRemaining?: number;
  signerFingerprint?: string;
  signedAt?: string | null;
  expiresAt?: string;
  manifestSha256?: string | null;
  signedManifest?: string;
}

export interface SecurityTxtDraftResponse {
  programId: string;
  slug: string;
  expiresAt: string;
  manifest: string;
}

async function readError(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { message?: unknown };
  if (typeof body.message === "string") return body.message;
  if (body.message && typeof (body.message as { message?: unknown }).message === "string") {
    return (body.message as { message: string }).message;
  }
  return fallback;
}

function orgHeaders(orgId: string, json = false): HeadersInit {
  return json ? { "Content-Type": "application/json", "x-organization-id": orgId } : { "x-organization-id": orgId };
}

export async function fetchSecurityTxtStatus(orgId: string, programId: string): Promise<SecurityTxtStatusResponse> {
  const res = await fetch(`/api/v1/programs/${encodeURIComponent(programId)}/security-txt`, {
    credentials: "include",
    headers: orgHeaders(orgId),
  });
  if (!res.ok) throw new Error(await readError(res, "Could not load security.txt status."));
  return res.json();
}

export async function requestSecurityTxtDraft(
  orgId: string,
  programId: string,
  expiresInDays: number,
): Promise<SecurityTxtDraftResponse> {
  const res = await fetch(`/api/v1/programs/${encodeURIComponent(programId)}/security-txt/draft`, {
    method: "POST",
    credentials: "include",
    headers: orgHeaders(orgId, true),
    body: JSON.stringify({ expiresInDays }),
  });
  if (!res.ok) throw new Error(await readError(res, "Could not build the security.txt draft."));
  return res.json();
}

export async function verifyStepUp(totpCode: string): Promise<void> {
  const res = await fetch("/api/auth/mfa/step-up", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ totpCode }),
  });
  if (!res.ok) throw new Error(await readError(res, "The authenticator code was not accepted."));
}

export async function publishSignedSecurityTxt(
  orgId: string,
  programId: string,
  signedManifest: string,
): Promise<SecurityTxtStatusResponse> {
  const res = await fetch(`/api/v1/programs/${encodeURIComponent(programId)}/security-txt`, {
    method: "POST",
    credentials: "include",
    headers: orgHeaders(orgId, true),
    body: JSON.stringify({ signedManifest }),
  });
  if (!res.ok) throw new Error(await readError(res, "The signed manifest was not accepted."));
  return res.json();
}
