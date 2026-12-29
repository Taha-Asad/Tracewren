"use client";

import { useState } from "react";
import { Checkbox } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { orgRequest } from "@/lib/api-client";
import { downloadTextFile } from "@/lib/settings-api";
import type { ReportItem } from "../types";
import styles from "./report.module.css";

/** The researcher asked to be thanked in public. An owner or admin decides; nothing is public before that. */
export function CreditCard({ report, organizationId, canDecide, onDecided }: { report: ReportItem; organizationId: string; canDecide: boolean; onDecided: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const credit = report.acknowledgment;
  if (!credit || !report.uuid) return null;

  const decide = async (publish: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await orgRequest(organizationId, `/api/v1/reports/${encodeURIComponent(report.uuid!)}/credit`, { method: "POST", body: { publish } }, "The answer was not saved");
      onDecided();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The answer was not saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.quiet} aria-label="Public credit">
      <h2>Public credit</h2>
      <p className="u-sm">
        {credit.status === "REQUESTED" && <>The researcher asks to be thanked on your program page as <strong>{credit.displayName}</strong>.</>}
        {credit.status === "PUBLISHED" && <><strong>{credit.displayName}</strong> is thanked on your program page.</>}
        {credit.status === "DECLINED" && <>You chose not to list <strong>{credit.displayName}</strong>.</>}
      </p>
      {canDecide ? (
        <div className="u-row">
          {credit.status !== "PUBLISHED" && <Button kind="quiet" disabled={busy} onClick={() => void decide(true)}>Thank them in public</Button>}
          {credit.status !== "DECLINED" && <Button kind="plain" disabled={busy} onClick={() => void decide(false)}>{credit.status === "PUBLISHED" ? "Take it down" : "Decline"}</Button>}
        </div>
      ) : credit.status === "REQUESTED" && <p className="u-sm u-soft">An owner or admin decides.</p>}
      {error && <Note kind="bad" title="Not saved">{error}</Note>}
    </section>
  );
}

/** FR-7.7: a signed file that proves how the report was closed, and holds no report text. */
export function CertificateCard({ report, organizationId }: { report: ReportItem; organizationId: string }) {
  const [hideAsset, setHideAsset] = useState(false);
  const [hideCommit, setHideCommit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      const redact = [hideAsset && "asset", hideCommit && "commit"].filter(Boolean).join(",");
      const doc = await orgRequest<unknown>(organizationId, `/api/v1/audit/reports/${encodeURIComponent(report.uuid!)}/closure-export${redact ? `?redact=${redact}` : ""}`, {}, "The certificate could not be made");
      downloadTextFile(`${report.id}-certificate.json`, JSON.stringify(doc, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The certificate could not be made.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.quiet} aria-label="Certificate">
      <h2>Closure certificate</h2>
      <p className="u-sm u-soft">A signed file for an auditor or customer. It shows every step and date, never the report itself, and can be checked without us.</p>
      <Checkbox label="Leave out the affected system" checked={hideAsset} onChange={(e) => setHideAsset(e.currentTarget.checked)} />
      <Checkbox label="Leave out the commit" checked={hideCommit} onChange={(e) => setHideCommit(e.currentTarget.checked)} />
      <Button kind="quiet" icon="download" disabled={busy} onClick={() => void download()}>{busy ? "Making it" : "Download"}</Button>
      {error && <Note kind="bad" title="No certificate was made">{error}</Note>}
    </section>
  );
}
