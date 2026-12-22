"use client";

import { useEffect, useState } from "react";
import { TextInput } from "@mantine/core";
import { StorageFull } from "@/components/art/StorageFull";
import { StorageOk } from "@/components/art/StorageOk";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import styles from "@/components/settings/settings.module.css";
import {
  EMERGENCY_GRANT_MAX_BYTES,
  fetchQuotaUsage,
  formatBytes,
  grantEmergencyReserve,
  type QuotaUsage,
  type QuotaWarning,
} from "./quota-api";

const WARNING_TEXT: Record<QuotaWarning, { kind: "bad" | "wait"; title: string; body: string }> = {
  INTAKE_QUOTA_90_PERCENT: {
    kind: "wait",
    title: "Report storage is 90% full",
    body: "New reports and attachments stop at 95%. Replies from researchers on open reports keep working.",
  },
  NEW_REPORT_INTAKE_QUOTA_EXCEEDED: {
    kind: "bad",
    title: "New reports are paused",
    body: "Report storage reached 95%, so new reports and attachments are refused. The last 5% is kept for researcher replies.",
  },
  SECURITY_RESERVE_80_PERCENT: {
    kind: "wait",
    title: "Security storage is 80% full",
    body: "Triage notes, fix records and audit entries use this space.",
  },
  SECURITY_RESERVE_PRIORITY0_ONLY: {
    kind: "wait",
    title: "Only critical security actions are accepted",
    body: "The last 300 KiB is kept for revocations, closures, failed retests and researcher replies.",
  },
  READ_ONLY_CAPACITY_LOCK: {
    kind: "bad",
    title: "This workspace is read-only",
    body: "Security storage is full. The owner can add emergency space below.",
  },
};

function UsageRow({ label, used, quota, percent }: { label: string; used: string; quota: string; percent: number }) {
  return (
    <div className={styles.usage}>
      <p><strong>{label}</strong><span className="u-sm u-soft">{formatBytes(used)} of {formatBytes(quota)}</span></p>
      <div className={styles.bar} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(percent))} data-level={percent >= 95 ? "full" : percent >= 80 ? "near" : undefined}><i style={{ transform: `scaleX(${Math.min(100, percent) / 100})` }} /></div>
    </div>
  );
}

/** FR-8.4 storage usage for the active organization, with the SRS warnings and the owner's emergency grant. */
export function StorageQuotaPanel({ orgId, role }: { orgId: string; role: string }) {
  const [usage, setUsage] = useState<QuotaUsage | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [grantError, setGrantError] = useState<string | null>(null);
  const [granted, setGranted] = useState(false);

  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchQuotaUsage(orgId).then(
      (next) => {
        if (cancelled) return;
        setUsage(next);
        setLoadError(null);
      },
      (err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "Could not load storage usage.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [orgId, reloadKey]);

  if (loadError) return <Note kind="bad" title="Storage use could not be loaded">{loadError}</Note>;
  if (!usage) return null;

  const reserveWarning = usage.warnings.some((w) => w === "SECURITY_RESERVE_PRIORITY0_ONLY" || w === "READ_ONLY_CAPACITY_LOCK");
  const canGrant =
    role === "ORG_OWNER" && reserveWarning && Number(usage.reserve.emergencyGrantedBytes) < EMERGENCY_GRANT_MAX_BYTES;
  const codeValid = /^\d{6}$/.test(code.replace(/\s+/g, ""));

  const grant = async () => {
    setBusy(true);
    setGrantError(null);
    try {
      await grantEmergencyReserve(orgId, code.replace(/\s+/g, ""));
      setCode("");
      setGranted(true);
      setReloadKey((k) => k + 1);
    } catch (err: unknown) {
      setGrantError(err instanceof Error ? err.message : "Emergency space could not be granted.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="u-stack" data-testid="storage-quota-panel">
      <div className={styles.storage}>
        {usage.warnings.length ? <StorageFull width={200} /> : <StorageOk width={200} />}
        <div className="u-stack">
          <UsageRow label="Reports and replies" used={usage.intake.usedBytes} quota={usage.intake.quotaBytes} percent={usage.intake.percent} />
          <UsageRow label="Security records" used={usage.reserve.usedBytes} quota={usage.reserve.quotaBytes} percent={usage.reserve.percent} />
          <UsageRow label="Attachments" used={usage.r2.usedBytes} quota={usage.r2.quotaBytes} percent={usage.r2.percent} />
        </div>
      </div>
      {usage.warnings.map((w) => <div key={w} data-testid={`quota-warning-${w}`}><Note kind={WARNING_TEXT[w].kind} title={WARNING_TEXT[w].title}>{WARNING_TEXT[w].body}</Note></div>)}
      {granted && <Note kind="ok" title="Added 1 MiB of emergency security space." />}
      {canGrant && (
        <form className="u-stack" onSubmit={(e) => { e.preventDefault(); if (codeValid && !busy) void grant(); }}>
          <p>Add 1 MiB of emergency security space (up to 2 MiB in total). Confirm with your authenticator code.</p>
          <TextInput label="Authenticator code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.currentTarget.value)} />
          <div><Button type="submit" disabled={busy || !codeValid}>Add 1 MiB</Button></div>
          {grantError && <Note kind="bad" title="No space was added">{grantError}</Note>}
        </form>
      )}
    </div>
  );
}
