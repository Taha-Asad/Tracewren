"use client";

import { useMemo, useState } from "react";
import { Select, Stack, TextInput, Textarea } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import type { ReportItem } from "../types";
import { StepUpCodeInput } from "../StepUpCodeInput";
import { transitionServerReportState } from "../storage";
import { verifyStepUp, TOTP_CODE_RE } from "@/lib/api-client";
import { encryptReportNote } from "@/lib/report-crypto";
import {
  REJECTION_CODES,
  TriageAction,
  canonicalCandidates,
  stateLabel,
  triageActionsFor,
} from "./triage-actions";
import styles from "./report.module.css";

export interface ReportTransitionResult {
  reportUuid: string;
  toState: string;
  stateVersion: number;
}

export interface ReportTriagePanelProps {
  report: ReportItem;
  reports: ReportItem[];
  organizationId: string | null;
  isOwner: boolean;
  onTransitioned: (result: ReportTransitionResult) => void;
}

function tomorrowIso(): string {
  const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

/**
 * FR-5.1 / FR-5.5a / FR-7.3 / FR-7.5 / FR-7.6 triage decisions for one report. Every decision goes
 * through the audited lifecycle route; notes are encrypted in this browser before they leave it.
 */
export function ReportTriagePanel({ report, reports, organizationId, isOwner, onTransitioned }: ReportTriagePanelProps) {
  const actions = useMemo(() => triageActionsFor(report, isOwner), [report, isOwner]);
  const candidates = useMemo(() => canonicalCandidates(reports, report), [reports, report]);
  const [selected, setSelected] = useState<TriageAction | null>(null);
  const [note, setNote] = useState("");
  const [rejectionCode, setRejectionCode] = useState<string | null>(null);
  const [canonicalId, setCanonicalId] = useState<string | null>(null);
  const [reviewDate, setReviewDate] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ from: string | undefined; to: string } | null>(null);
  // The report has moved on since this decision, so "Recorded" would now contradict its state.
  if (done && report.state !== done.from && report.state !== done.to) setDone(null);

  const choose = (action: TriageAction) => {
    setSelected(action);
    setNote("");
    setRejectionCode(null);
    setCanonicalId(null);
    setReviewDate("");
    setTotpCode("");
    setError(null);
    setDone(null);
  };

  const validate = (action: TriageAction): string | null => {
    if (!report.uuid) return "This report has not been saved on the server yet.";
    if (action.needsRejectionCode && !rejectionCode) return "Choose why the report is invalid.";
    if (action.needsCanonicalReport && !canonicalId) return "Choose the original report.";
    if (action.note?.required && !note.trim()) return `${action.note.label} is required.`;
    if (action.needsReviewDate) {
      if (!reviewDate) return "Choose a review date.";
      if (new Date(reviewDate).getTime() <= Date.now()) return "The review date must be in the future.";
    }
    if (action.needsStepUp && !TOTP_CODE_RE.test(totpCode.replace(/\s+/g, ""))) return "Enter the 6-digit code from your authenticator app.";
    if (action.note && note.trim() && !organizationId) return "The report's encryption scope is unavailable.";
    return null;
  };

  const submit = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    if (!selected || busy) return;
    const problem = validate(selected);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const extra: Record<string, unknown> = {};
      if (selected.needsRejectionCode) extra.rejectionCode = rejectionCode;
      if (selected.needsCanonicalReport) extra.duplicateOfReportId = canonicalId;
      if (selected.needsReviewDate) extra.riskReviewDate = new Date(`${reviewDate}T00:00:00Z`).toISOString();
      if (selected.note && note.trim()) {
        const encrypted = await encryptReportNote({
          reportId: report.uuid!,
          organizationId: organizationId!,
          audience: selected.note.audience,
          plaintext: note,
        });
        extra[selected.note.field] = encrypted.armored;
      }
      if (selected.needsStepUp) await verifyStepUp(totpCode);
      const result = await transitionServerReportState(report.uuid!, selected.targetState, extra);
      const stateVersion = typeof result.stateVersion === "number" ? result.stateVersion : (report.stateVersion ?? 0) + 1;
      onTransitioned({ reportUuid: report.uuid!, toState: selected.targetState, stateVersion });
      setDone({ from: report.state, to: selected.targetState });
      setSelected(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The decision could not be recorded.");
    } finally {
      setBusy(false);
    }
  };

  if (actions.length === 0 && !done) return null;
  return (
    <div className={styles.stack} role="group" aria-label="Triage decision">
      {done && <Note kind="ok" title={`Recorded: ${stateLabel(done.to)}.`} />}
      {!selected && (
        <div className={styles.actions}>
          {actions.filter((a) => a.tone === "primary").map((a) => <Button key={a.id} size="lg" onClick={() => choose(a)}>{a.label}</Button>)}
          {actions.some((a) => a.tone !== "primary") && <div className={styles.others}>{actions.filter((a) => a.tone !== "primary").map((a) => <Button key={a.id} kind="plain" trail="right" onClick={() => choose(a)}>{a.label}</Button>)}</div>}
        </div>
      )}
      {selected && (
        <form onSubmit={submit} noValidate>
          <Stack gap={16}>
            <p className="u-soft">{selected.explanation}</p>
            {selected.needsRejectionCode && (
              <Select
                label="Reason"
                placeholder="Choose a reason"
                data={REJECTION_CODES.map((c) => ({ value: c.value, label: c.label }))}
                value={rejectionCode}
                onChange={setRejectionCode}
                required
                allowDeselect={false}
                comboboxProps={{ withinPortal: false }}
              />
            )}
            {selected.needsCanonicalReport && (
              <Select
                label="Original report"
                placeholder={candidates.length ? "Choose the report this duplicates" : "No other open reports"}
                data={candidates.map((r) => ({ value: r.uuid!, label: `${r.id} (${stateLabel(r.state)})` }))}
                value={canonicalId}
                onChange={setCanonicalId}
                searchable
                required
                disabled={candidates.length === 0}
                comboboxProps={{ withinPortal: false }}
              />
            )}
            {selected.note && (
              <Textarea
                label={selected.note.label}
                description={
                  selected.note.audience === "researcher"
                    ? "Encrypted in your browser for the researcher and the program's defenders."
                    : "Encrypted in your browser for the program's defenders only."
                }
                minRows={3}
                maxLength={8000}
                value={note}
                onChange={(e) => setNote(e.currentTarget.value)}
                required={selected.note.required}
              />
            )}
            {selected.needsReviewDate && (
              <TextInput
                type="date"
                label="Review again on"
                min={tomorrowIso()}
                value={reviewDate}
                onChange={(e) => setReviewDate(e.currentTarget.value)}
                required
              />
            )}
            {selected.needsStepUp && <StepUpCodeInput value={totpCode} onChange={setTotpCode} />}
            {error && <Note kind="bad" title="Not recorded">{error}</Note>}
            <div className="u-row">
              <Button type="submit" busy={busy} disabled={busy} kind={selected.tone === "danger" ? "danger" : "primary"}>{busy ? "Working" : `Confirm: ${selected.label.toLowerCase()}`}</Button>
              <Button kind="quiet" onClick={() => setSelected(null)} disabled={busy}>Back</Button>
            </div>
          </Stack>
        </form>
      )}
    </div>
  );
}
