/**
 * Shared browser API helpers: readable server errors and the FR-1.3c 10-minute TOTP step-up.
 * Every workspace mutation throws on a non-2xx response; nothing reports success it did not get.
 */

export const TOTP_CODE_RE = /^\d{6}$/;

/** Turns a Nest error body ({ message: string | string[] | { message } }) into one readable line. */
export async function readApiError(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { message?: unknown; code?: unknown };
  const msg = body.message;
  if (typeof msg === "string" && msg.trim()) return msg;
  if (Array.isArray(msg) && msg.length) return msg.map(String).join(". ");
  if (msg && typeof (msg as { message?: unknown }).message === "string") return (msg as { message: string }).message;
  return `${fallback} (HTTP ${res.status})`;
}

/** Verifies a fresh authenticator code for this session (valid 10 minutes server-side). */
export async function verifyStepUp(totpCode: string): Promise<void> {
  const code = totpCode.trim();
  if (!TOTP_CODE_RE.test(code)) throw new Error("Enter the 6-digit code from your authenticator app.");
  const res = await fetch("/api/auth/mfa/step-up", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ totpCode: code }),
  });
  if (!res.ok) throw new Error(await readApiError(res, "The authenticator code was not accepted"));
}

export function orgJsonHeaders(orgId: string): Record<string, string> {
  return { "Content-Type": "application/json", "x-organization-id": orgId };
}

/** JSON request in the active organization; throws the server's message on failure. */
export async function orgRequest<T>(
  orgId: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
  fallback = "The request failed",
): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? "GET",
    credentials: "include",
    headers: orgJsonHeaders(orgId),
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  if (!res.ok) throw new Error(await readApiError(res, fallback));
  return (await res.json().catch(() => ({}))) as T;
}
