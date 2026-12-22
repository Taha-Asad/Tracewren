"use client";

import { useEffect, useState } from "react";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { shortDate } from "@/lib/report-words";
import { formatFingerprint } from "@/lib/security-txt";
import { fetchSecurityTxtStatus, type SecurityTxtStatusResponse } from "./security-txt-api";
import { SecurityTxtSignModal } from "./SecurityTxtSignModal";

export interface ProgramSecurityTxtPanelProps {
  orgId: string;
  programId: string;
  programSlug: string;
  visibility: string;
  /** Only the organization owner signs (FR-2.2). */
  canSign: boolean;
}

const STATUS: Record<string, [string | undefined, string]> = {
  NOT_PUBLISHED: [undefined, "Not signed"],
  VALID: [undefined, "Signed"],
  EXPIRING_SOON: ["honey", "Expires soon"],
  EXPIRED: ["ember", "Expired"],
  KEY_REVOKED: ["ember", "Signing key revoked"],
};

export function ProgramSecurityTxtPanel({ orgId, programId, programSlug, visibility, canSign }: ProgramSecurityTxtPanelProps) {
  const [status, setStatus] = useState<SecurityTxtStatusResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [signOpen, setSignOpen] = useState(false);

  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!orgId || !programId || visibility !== "PUBLIC") return;
    let cancelled = false;
    fetchSecurityTxtStatus(orgId, programId)
      .then((next) => {
        if (cancelled) return;
        setStatus(next);
        setLoadError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "Could not load security.txt status.");
      });
    return () => {
      cancelled = true;
    };
  }, [orgId, programId, visibility, reloadTick]);

  const downloadSigned = () => {
    if (!status?.signedManifest) return;
    const url = URL.createObjectURL(new Blob([status.signedManifest], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "security.txt";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (visibility !== "PUBLIC") {
    return <p className="u-sm u-soft" data-testid="security-txt-panel">security.txt is published for public programs only.</p>;
  }

  const [kind, label] = STATUS[status?.status ?? "NOT_PUBLISHED"] ?? STATUS.NOT_PUBLISHED;
  return (
    <div className="u-stack" data-testid="security-txt-panel">
      <div className="u-row"><strong>security.txt</strong><span className="u-chip" data-kind={kind}>{label}</span></div>
      {status?.published && (
        <p className="u-sm u-soft">
          Valid until {shortDate(status.expiresAt) ?? "an unknown date"}
          {typeof status.daysRemaining === "number" && status.status !== "EXPIRED" ? ` (${status.daysRemaining} days left)` : ""}. Signed with <span className="u-mono u-break">{formatFingerprint(status.signerFingerprint || "")}</span>
        </p>
      )}
      {status?.status === "EXPIRING_SOON" && <Note kind="wait" title={`This file expires in ${status.daysRemaining} days.`}>Sign a new one so researchers keep a valid contact.</Note>}
      {status?.status === "EXPIRED" && <Note kind="bad" title="This file has expired and is no longer served.">Sign a new one.</Note>}
      {status?.status === "KEY_REVOKED" && <Note kind="bad" title="This file is no longer served.">The key that signed it was revoked. Sign a new one.</Note>}
      {!status?.published && !loadError && (
        <p className="u-sm u-soft">{canSign ? "Researchers cannot verify this program's contact details until you sign its security.txt." : "The organization owner has not signed this program's security.txt yet."}</p>
      )}
      {loadError && <Note kind="bad" title="The status could not be loaded">{loadError}</Note>}
      {(canSign || status?.published) && (
        <div className="u-row">
          {canSign && <Button kind="quiet" onClick={() => setSignOpen(true)}>{status?.published ? "Re-sign" : "Sign"}</Button>}
          {status?.published && <Button kind="plain" icon="download" onClick={downloadSigned}>Download</Button>}
        </div>
      )}
      {canSign && <SecurityTxtSignModal opened={signOpen} onClose={() => setSignOpen(false)} orgId={orgId} programId={programId} programSlug={programSlug} onPublished={() => setReloadTick((t) => t + 1)} />}
    </div>
  );
}
