import { readApiError, verifyStepUp } from "./api-client";

export interface RecoveryCodeStatus { total: number; remaining: number }
export interface SignedInDevice { id: string; userAgent: string | null; ipAddress: string | null; createdAt: string; expiresAt: string; current: boolean }

async function call<T>(method: string, path: string, fallback: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/auth/${path}`, { method, credentials: "include", ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  if (!res.ok) throw new Error(await readApiError(res, fallback));
  return (await res.json().catch(() => ({}))) as T;
}

export const recoveryCodeStatus = () => call<RecoveryCodeStatus>("GET", "recovery-codes", "Your recovery codes could not be checked");

/** Replaces every earlier code. Needs a fresh authenticator code. */
export async function createRecoveryCodes(totpCode: string): Promise<string[]> {
  await verifyStepUp(totpCode);
  return (await call<{ codes: string[] }>("POST", "recovery-codes", "The recovery codes were not made", {})).codes;
}

export const enrollAuthenticator = (totpSecret: string, totpCode: string) => call<unknown>("POST", "enroll-totp", "Two-step sign-in was not turned on", { totpSecret, totpCode });

/** Moves to a new app with a recovery code, and returns the fresh set that replaces the old codes. */
export const replaceAuthenticator = async (p: { password: string; recoveryCode: string; totpSecret: string; totpCode: string }) =>
  (await call<{ codes: string[] }>("POST", "mfa/replace", "The authenticator was not replaced", p)).codes;

export const listDevices = () => call<SignedInDevice[]>("GET", "sessions", "Your devices could not be listed");
export const endDevice = (id: string) => call<unknown>("DELETE", `sessions/${encodeURIComponent(id)}`, "That device was not signed out");
export const endOtherDevices = () => call<{ ended: number }>("DELETE", "sessions/others", "The other devices were not signed out");

const BROWSERS: Array<[RegExp, string]> = [[/Edg\//, "Edge"], [/OPR\//, "Opera"], [/Firefox\//, "Firefox"], [/Chrome\//, "Chrome"], [/Safari\//, "Safari"]];
const SYSTEMS: Array<[RegExp, string]> = [[/iPhone|iPad/, "iPhone or iPad"], [/Android/, "Android"], [/Windows/, "Windows"], [/Mac OS X/, "Mac"], [/Linux|X11/, "Linux"]];

/** "Firefox on Linux", as far as the browser says so itself. */
export function deviceName(userAgent: string | null): string {
  const find = (list: Array<[RegExp, string]>) => list.find(([re]) => re.test(userAgent ?? ""))?.[1];
  const browser = find(BROWSERS), system = find(SYSTEMS);
  return browser && system ? `${browser} on ${system}` : browser ?? system ?? "Unknown device";
}
