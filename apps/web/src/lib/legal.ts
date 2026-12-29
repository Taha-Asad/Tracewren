"use client";

import { useEffect, useState } from "react";

/** The version in force of each document. Null means the owner has not published it, so nobody is asked about it. */
export interface LegalVersions { terms: string | null; privacy: string | null }

const NONE: LegalVersions = { terms: null, privacy: null };

export async function loadLegalVersions(): Promise<LegalVersions> {
  const res = await fetch("/api/v1/public/legal").catch(() => null);
  if (!res?.ok) return NONE;
  const body = (await res.json().catch(() => null)) as Partial<LegalVersions> | null;
  const version = (v: unknown) => (typeof v === "string" && v ? v : null);
  return { terms: version(body?.terms), privacy: version(body?.privacy) };
}

/** If this cannot be read the server still refuses a sign-up without consent, and says what is missing. */
export function useLegalVersions(): LegalVersions {
  const [versions, setVersions] = useState(NONE);
  useEffect(() => {
    let live = true;
    void loadLegalVersions().then((v) => { if (live) setVersions(v); });
    return () => { live = false; };
  }, []);
  return versions;
}

export const needsConsent = (v: LegalVersions) => Boolean(v.terms || v.privacy);

/** What the server records: which version of each document this person ticked. */
export const consentFields = (v: LegalVersions) => ({
  ...(v.terms ? { acceptedTermsVersion: v.terms } : {}),
  ...(v.privacy ? { acceptedPrivacyVersion: v.privacy } : {}),
});
