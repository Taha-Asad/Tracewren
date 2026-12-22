import { readApiError } from "@/lib/api-client";
import { parseProgramKeyringArmor } from "@/lib/openpgp-v6";

export interface Keyring { publicKeys: string[]; recipientSetVersion: number }

/** Loads a set of public keys to seal to. Fails closed: with no keys nothing is encrypted or sent. */
export async function loadKeyring(path: string, headers: Record<string, string> = {}): Promise<Keyring> {
  const res = await fetch(path, { credentials: "include", headers });
  if (!res.ok) throw new Error(await readApiError(res, "The team's keys could not be loaded, so nothing was sent"));
  const { publicKeys, recipientSetVersion } = parseProgramKeyringArmor(await res.text());
  if (!publicKeys.length || !recipientSetVersion) throw new Error("The team's keys are not complete right now, so nothing was sent.");
  return { publicKeys, recipientSetVersion };
}

/** The keys of the team behind one report. It works for private programs, which have no public key page (G-30). */
export const loadReportKeyring = (organizationId: string, reportId: string) =>
  loadKeyring(`/api/v1/reports/${encodeURIComponent(reportId)}/keyring`, { "x-organization-id": organizationId });
