/** FR-8.4 storage quota client: tenant usage, warnings and the owner's emergency reserve grant. */
export type QuotaWarning =
  | "INTAKE_QUOTA_90_PERCENT"
  | "NEW_REPORT_INTAKE_QUOTA_EXCEEDED"
  | "SECURITY_RESERVE_80_PERCENT"
  | "SECURITY_RESERVE_PRIORITY0_ONLY"
  | "READ_ONLY_CAPACITY_LOCK";

export interface QuotaUsage {
  organizationId: string;
  intake: { usedBytes: string; quotaBytes: string; newSubmissionCeilingBytes: string; percent: number };
  reserve: { usedBytes: string; quotaBytes: string; priority0FloorStartsAtBytes: string; percent: number; emergencyGrantedBytes: string };
  r2: { usedBytes: string; quotaBytes: string; percent: number };
  warnings: QuotaWarning[];
}

export const EMERGENCY_GRANT_MAX_BYTES = 2 * 1_048_576;

async function readError(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { message?: unknown };
  if (typeof body.message === "string") return body.message;
  if (body.message && typeof (body.message as { message?: unknown }).message === "string") {
    return (body.message as { message: string }).message;
  }
  return fallback;
}

export async function fetchQuotaUsage(orgId: string): Promise<QuotaUsage> {
  const res = await fetch(`/api/v1/organizations/${encodeURIComponent(orgId)}/quota`, {
    credentials: "include",
    headers: { "x-organization-id": orgId },
  });
  if (!res.ok) throw new Error(await readError(res, "Could not load storage usage."));
  const body = (await res.json().catch(() => null)) as Partial<QuotaUsage> | null;
  if (!body || !Array.isArray(body.warnings) || !body.intake || !body.reserve || !body.r2) {
    throw new Error("Storage usage is unavailable right now.");
  }
  return body as QuotaUsage;
}

/** Verifies a fresh authenticator code, then grants +1 MiB of emergency security reserve. */
export async function grantEmergencyReserve(orgId: string, totpCode: string): Promise<void> {
  const stepUp = await fetch("/api/auth/mfa/step-up", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ totpCode }),
  });
  if (!stepUp.ok) throw new Error(await readError(stepUp, "The authenticator code was not accepted."));
  const res = await fetch(`/api/v1/admin/organizations/${encodeURIComponent(orgId)}/quota`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json", "x-organization-id": orgId },
    body: "{}",
  });
  if (!res.ok) throw new Error(await readError(res, "Emergency space could not be granted."));
}

export function formatBytes(value: string | number): string {
  const n = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(n) || n < 1024) return `${Number.isFinite(n) ? n : 0} B`;
  if (n < 1_048_576) return `${(n / 1024).toFixed(1)} KiB`;
  if (n < 1_073_741_824) return `${(n / 1_048_576).toFixed(1)} MiB`;
  return `${(n / 1_073_741_824).toFixed(2)} GiB`;
}
