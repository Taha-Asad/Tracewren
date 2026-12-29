"use client";

import { useState } from "react";
import { Checkbox, Modal, Select, Stack, Textarea, TextInput } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import type { InternalVerificationAttestation } from "../report/report-actions";

export interface RecordInternalVerificationModalProps {
  opened: boolean;
  onClose: () => void;
  testerName?: string;
  /** Resolves when the server has recorded the result; rejects with a message to show. */
  onConfirm: (attestation: InternalVerificationAttestation) => Promise<void>;
}

/** FR-7.2 / FR-7.4: the team's own retest of the live attempt. A pass closes the report as verified by the team. */
export function RecordInternalVerificationModal({ opened, onClose, testerName: defaultName = "", onConfirm }: RecordInternalVerificationModalProps) {
  const [outcome, setOutcome] = useState<"PASS" | "FAIL" | null>(null);
  const [environment, setEnvironment] = useState("");
  const [testerName, setTesterName] = useState(defaultName);
  const [notes, setNotes] = useState("");
  const [evidenceLog, setEvidenceLog] = useState("");
  const [verifierAuthoredFix, setAuthored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!outcome) return setError("Say whether the problem still happens.");
    if (!environment.trim() || !testerName.trim() || !notes.trim()) return setError("Say where you tested, who tested, and what you saw.");
    setBusy(true);
    setError(null);
    try {
      await onConfirm({ outcome, environment: environment.trim(), notes: notes.trim(), testerName: testerName.trim(), evidenceLog, verifierAuthoredFix });
      setNotes("");
      setEvidenceLog("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The result was not recorded.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Record your team’s retest" size="lg" centered>
      <form onSubmit={submit} noValidate>
        <Stack gap={18}>
          <Select label="Result" placeholder="Choose what you saw" value={outcome} onChange={(v) => setOutcome(v === "PASS" || v === "FAIL" ? v : null)} data={[{ value: "PASS", label: "It is fixed" }, { value: "FAIL", label: "It still happens" }]} description="Fixed closes the report as verified by the team. Still happens sends it back for another fix." required />
          <TextInput label="Where you tested" placeholder="Production, release 2.4.1" value={environment} onChange={(e) => setEnvironment(e.currentTarget.value)} required />
          <TextInput label="Who tested" value={testerName} onChange={(e) => setTesterName(e.currentTarget.value)} required />
          <Textarea label="What you did and saw" description="Sealed for the researcher and your team." autosize minRows={3} value={notes} onChange={(e) => setNotes(e.currentTarget.value)} required />
          <Textarea label="Output or log (optional)" autosize minRows={2} value={evidenceLog} onChange={(e) => setEvidenceLog(e.currentTarget.value)} spellCheck={false} />
          <Checkbox checked={verifierAuthoredFix} onChange={(e) => setAuthored(e.currentTarget.checked)} label="I wrote or reviewed this fix myself" description="Shown in the record. Someone else testing it is stronger proof." />
          {error && <Note kind="bad" title="Not recorded">{error}</Note>}
          <div className="u-row"><Button type="submit" size="lg" icon="lock" busy={busy} disabled={busy}>{busy ? "Recording" : "Record the result"}</Button><Button size="lg" kind="quiet" onClick={onClose} disabled={busy}>Cancel</Button></div>
        </Stack>
      </form>
    </Modal>
  );
}
