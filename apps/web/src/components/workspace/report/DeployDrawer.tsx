"use client";

import { useState } from "react";
import { Drawer, Select, TextInput } from "@mantine/core";
import { Note, Pairs } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import type { ReportItem } from "../types";
import { askForRetest, type Remediation } from "./report-actions";
import styles from "./report.module.css";

function DeployForm({ report, fix, onDone }: { report: ReportItem; fix: Remediation; onDone: () => void }) {
  const [env, setEnv] = useState("Production");
  const [version, setVersion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!version.trim()) return setError("Enter the version or tag that is running.");
    setBusy(true);
    setError(null);
    try {
      await askForRetest(report, fix, { deploymentEnv: env, deployedVersion: version });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The retest was not requested.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className={styles.stack} onSubmit={submit} noValidate>
      <Pairs rows={[["Fix", <span key="f" className="u-mono u-break">{fix.commitSha ? fix.commitSha.slice(0, 12) : "Sealed configuration"}</span>], ["Attempt", fix.attemptNo]]} />
      <Select label="Where is it running?" data={[{ value: "Production", label: "Production" }, { value: "Pre-Production", label: "Pre-production" }, { value: "Staging", label: "Staging" }]} value={env} onChange={(v) => setEnv(v || "Production")} allowDeselect={false} />
      <TextInput label="Version or tag" description="The researcher sees this, so they test the right one." required value={version} onChange={(e) => setVersion(e.currentTarget.value)} maxLength={64} />
      <Note kind="wait" title="The researcher gets 14 days to test it.">If they do not answer, your team can test it or close the report as not retested.</Note>
      {error && <Note kind="bad" title="The retest was not requested">{error}</Note>}
      <div><Button type="submit" size="lg" busy={busy} disabled={busy}>{busy ? "Sending" : "Ask for a retest"}</Button></div>
    </form>
  );
}

export function DeployDrawer({ opened, onClose, fix, ...props }: { opened: boolean; onClose: () => void; report: ReportItem; fix: Remediation | null; onDone: () => void }) {
  return <Drawer opened={opened} onClose={onClose} position="right" size="md" title="Where is the fix running?">{opened && fix && <DeployForm fix={fix} {...props} />}</Drawer>;
}
