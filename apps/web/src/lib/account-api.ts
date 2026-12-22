import { readApiError } from "@/lib/api-client";
import { generateOpenPgpV6Keypair } from "@/lib/openpgp-v6";

async function postJson(path: string, body: unknown, fallback: string): Promise<unknown> {
  const res = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readApiError(res, fallback));
  return res.json().catch(() => ({}));
}

/** SCR-09: asks for a reset link. The server answers the same way whether or not the address has an account. */
export async function requestPasswordReset(email: string): Promise<void> {
  await postJson("/api/auth/password-reset/request", { email: email.trim() }, "The reset request could not be sent");
}

/** SCR-09 / FR-1.3b: sets a new password with the emailed token; every session of the account is signed out. */
export async function confirmPasswordReset(token: string, newPassword: string): Promise<void> {
  await postJson("/api/auth/password-reset/confirm", { token, newPassword }, "The password could not be reset");
}

export interface RegisteredResearcher {
  user: { id: string; email: string; fullName: string | null };
  publicKeyArmored: string;
  privateKeyArmored: string;
  fingerprint: string;
}

/**
 * SCR-09 /auth/register: generates the researcher's OpenPGP v6 key in this browser (protected by its own
 * passphrase), then creates the account with only the public half. The caller must offer the private key
 * as a download: without it the researcher cannot read replies to their reports.
 */
export async function registerResearcher(params: {
  email: string;
  password: string;
  fullName: string;
  keyPassphrase: string;
  consent?: { acceptedTermsVersion?: string; acceptedPrivacyVersion?: string };
}): Promise<RegisteredResearcher> {
  // The public key is shown to the programs the researcher reports to, so its user ID carries no personal data.
  const kp = await generateOpenPgpV6Keypair({ name: "BugBountyTracker researcher", email: "researcher@anon.invalid", passphrase: params.keyPassphrase });
  const out = (await postJson(
    "/api/auth/register",
    {
      email: params.email.trim(),
      password: params.password,
      fullName: params.fullName.trim() || undefined,
      publicKeyArmor: kp.publicKeyArmored,
      fingerprint: kp.fingerprint,
      ...params.consent,
    },
    "The account could not be created",
  )) as { user: RegisteredResearcher["user"] };
  return { user: out.user, publicKeyArmored: kp.publicKeyArmored, privateKeyArmored: kp.privateKeyArmored, fingerprint: kp.fingerprint };
}
