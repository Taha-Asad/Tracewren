"use client";

import { shortDate } from "@/lib/report-words";
import { useEffect, useState } from "react";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { formatFingerprint, verifySecurityTxtInBrowser, type BrowserVerificationResult } from "@/lib/security-txt";
import { LoadingLine } from "@/components/ui/Loading";

interface PublicSecurityTxtRecord {
  slug: string;
  organizationName: string;
  organizationDomain: string | null;
  domainVerified: boolean;
  signedManifest: string;
  signerFingerprint: string;
  signerPublicKeyArmor: string;
  signedAt: string;
  expiresAt: string;
  status: "VALID" | "EXPIRING_SOON" | "EXPIRED" | "KEY_REVOKED" | "SIGNATURE_INVALID";
  crossCheckUrl: string | null;
}

const SERVER_STATUS: Record<PublicSecurityTxtRecord["status"], { kind?: "bad" | "wait"; label: string }> = {
  VALID: { label: "Signature valid" },
  EXPIRING_SOON: { kind: "wait", label: "Valid, expiring soon" },
  EXPIRED: { kind: "bad", label: "Expired" },
  KEY_REVOKED: { kind: "bad", label: "Signing key revoked" },
  SIGNATURE_INVALID: { kind: "bad", label: "Signature invalid" },
};

function CheckRow({ ok, label }: { ok: boolean; label: string }) {
  return <li>{ok ? "Pass" : "Fail"}: {label}</li>;
}

export function SecurityTxtVerificationCard({ slug, own }: { slug: string; /** The visitor belongs to the team whose key this is. */ own?: boolean }) {
  const [record, setRecord] = useState<PublicSecurityTxtRecord | null>(null);
  const [state, setState] = useState<"loading" | "missing" | "ready" | "error">("loading");
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<BrowserVerificationResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/public/programs/${encodeURIComponent(slug)}/security-txt`)
      .then(async (res) => {
        if (cancelled) return;
        if (res.status === 404) {
          setState("missing");
          return;
        }
        if (!res.ok) throw new Error("unavailable");
        const body = (await res.json().catch(() => null)) as PublicSecurityTxtRecord | null;
        if (
          !body ||
          typeof body.signedManifest !== "string" ||
          typeof body.signerFingerprint !== "string" ||
          !(body.status in SERVER_STATUS)
        ) {
          throw new Error("malformed");
        }
        setRecord(body);
        setState("ready");
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const runVerification = async () => {
    if (!record) return;
    setVerifying(true);
    try {
      setResult(
        await verifySecurityTxtInBrowser({
          signedManifest: record.signedManifest,
          signerPublicKeyArmor: record.signerPublicKeyArmor,
          advertisedFingerprint: record.signerFingerprint,
          expectedCanonicalUrl: `${window.location.origin}/api/v1/programs/${encodeURIComponent(slug)}/security.txt`,
        }),
      );
    } finally {
      setVerifying(false);
    }
  };

  const fileUrl = `/api/v1/programs/${encodeURIComponent(slug)}/security.txt`;

  return (
    <section data-testid="security-txt-verification">
      <div className="u-row u-between">
        <h2>{own ? "Your signed contact file" : "Check their key"}</h2>
        {record && <span className="u-status" data-kind={SERVER_STATUS[record.status].kind}>{SERVER_STATUS[record.status].label}</span>}
      </div>
      {state === "loading" && <LoadingLine>Loading signature details</LoadingLine>}
      {state === "missing" && <p className="u-soft">{own ? "You have not published a signed security.txt yet, so researchers cannot verify your contact details. The owner signs it under Programs in the workspace." : "This program has not published a signed security.txt yet, so its contact details cannot be verified by signature."}</p>}
      {state === "error" && <Note kind="wait" title="Signature details are unavailable right now." />}

      {state === "ready" && record && (
        <>
          <p className="u-soft">Signed by the owner of {record.organizationName} on {shortDate(record.signedAt)}, valid until {shortDate(record.expiresAt)}.</p>
          <p className="u-mono u-break" style={{ fontSize: "var(--type-ui)", fontWeight: 500 }} aria-label="Signing key fingerprint">{formatFingerprint(record.signerFingerprint)}</p>
          <p className="u-sm u-soft">
            {record.crossCheckUrl ? (
              <>Compare it with the copy on their own site: <a className="u-break" href={record.crossCheckUrl} target="_blank" rel="noopener noreferrer">{record.crossCheckUrl}</a>. If they differ, stop.</>
            ) : (
              "This organization has not verified a domain, so there is no independent copy of the fingerprint to compare against."
            )}
          </p>
          <div className="u-row">
            <Button kind="quiet" disabled={verifying} onClick={() => void runVerification()}>{verifying ? "Checking" : "Verify in my browser"}</Button>
            <a className="u-link" href={fileUrl} target="_blank" rel="noopener noreferrer">View signed file</a>
          </div>
          {result && (
            <Note kind={result.trusted ? "ok" : "bad"} title={result.trusted ? "Verified in your browser" : "Verification failed"}>
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                <CheckRow ok={result.fingerprintMatches} label="the signing key matches the fingerprint shown above" />
                <CheckRow ok={result.signatureValid} label="the signature covers the file exactly as served" />
                <CheckRow ok={result.canonicalMatches} label="the file names this program's address as its canonical location" />
                <CheckRow ok={result.notExpired} label="the file has not expired" />
              </ul>
              {result.error}
            </Note>
          )}
        </>
      )}
    </section>
  );
}
