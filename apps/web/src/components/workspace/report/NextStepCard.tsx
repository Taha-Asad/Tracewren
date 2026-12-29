"use client";

import { useState } from "react";
import { Textarea } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { shortDate, stateWords } from "@/lib/report-words";
import { RecordInternalVerificationModal } from "../modals/RecordInternalVerificationModal";
import type { ReportItem } from "../types";
import { DeployDrawer } from "./DeployDrawer";
import { FixDrawer } from "./FixDrawer";
import { ReportTriagePanel, type ReportTransitionResult } from "./ReportTriagePanel";
import { cancelFix, recordInternalVerification, type Remediation } from "./report-actions";
import styles from "./report.module.css";

export interface NextStepCardProps {
  report: ReportItem;
  reports: ReportItem[];
  organizationId: string;
  userName: string;
  isOwner: boolean;
  canWrite: boolean;
  fix: Remediation | null;
  onChanged: () => void;
  onTransitioned: (r: ReportTransitionResult) => void;
}

const HEAD: Record<string, [string, string]> = {
  NEW: ["Read it, then start triage.", "The researcher is waiting for a first reply."],
  TRIAGING: ["Is it real, and is it yours?", "Accept it, ask a question or close it with a reason."],
  NEED_MORE_INFO: ["Waiting for the researcher.", "They have 14 days to answer your question in the conversation."],
  ACCEPTED: ["Fix it, then link the fix.", "Link the commit when it is ready."],
  FIX_PROPOSED: ["Is the fix live?", "Say where it is running and the researcher is asked to test it."],
  RETEST_PENDING: ["Waiting for the retest.", "The researcher is testing the live fix. Your team can also test it."],
};

const ICON: Record<string, IconName> = { NEW: "eye", TRIAGING: "scope", NEED_MORE_INFO: "clock", ACCEPTED: "commit", FIX_PROPOSED: "globe", RETEST_PENDING: "retry" };

/** One card that always answers "what now?", whoever's move it is. */
export function NextStepCard({ report, reports, organizationId, userName, isOwner, canWrite, fix, onChanged, onTransitioned }: NextStepCardProps) {
  const [open, setOpen] = useState<"fix" | "deploy" | "verify" | "cancel" | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = report.state ?? "";
  const [title, text] = HEAD[state] ?? [`${stateWords(state)}.`, "Nothing else is needed. You can reopen it if something changed."];
  const done = () => { setOpen(null); onChanged(); };

  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      await cancelFix(report, organizationId, reason);
      setReason("");
      done();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The fix was not cancelled.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`u-panel ${styles.stack} ${styles.next}`} aria-label="Next step">
      <div className={styles.nextHead}><span><Icon name={ICON[state] ?? "check"} size={22} /></span><h2>{title}</h2><p className="u-soft">{text}{state === "RETEST_PENDING" && shortDate(report.retestTimeoutDue) && ` Until ${shortDate(report.retestTimeoutDue)}.`}</p></div>
      {report.capacityDeadlinePaused && <Note kind="wait" title="Deadlines are paused.">Storage is full. They start again when there is space.</Note>}
      {!canWrite ? <p className="u-sm u-soft">Your role can read this report but not change it.</p> : (
        <>
          {state === "ACCEPTED" && <Button size="lg" icon="commit" onClick={() => setOpen("fix")}>Link a fix</Button>}
          {state === "FIX_PROPOSED" && open !== "cancel" && <div className={styles.actions}><Button size="lg" icon="globe" disabled={!fix} onClick={() => setOpen("deploy")}>It is live</Button><Button kind="plain" onClick={() => setOpen("cancel")}>Cancel this fix</Button></div>}
          {open === "cancel" && state === "FIX_PROPOSED" && (
            <Note kind="wait" title="Cancel this fix?">
              The report goes back to needing a fix. This attempt stays in the history.
              <Textarea mt={12} label="Why?" description="Only your team can open this." required autosize minRows={2} value={reason} onChange={(e) => setReason(e.currentTarget.value)} />
              <div className="u-row" style={{ marginTop: 12 }}><Button kind="danger" disabled={busy || !reason.trim()} onClick={() => void cancel()}>Cancel the fix</Button><Button kind="quiet" onClick={() => setOpen(null)}>Keep it</Button></div>
            </Note>
          )}
          {error && <Note kind="bad" title="That did not work">{error}</Note>}
          {state === "RETEST_PENDING" && <Button kind="quiet" onClick={() => setOpen("verify")}>We tested it ourselves</Button>}
          <ReportTriagePanel key={report.uuid} report={report} reports={reports} organizationId={organizationId} isOwner={isOwner} onTransitioned={onTransitioned} />
        </>
      )}
      <FixDrawer opened={open === "fix"} onClose={() => setOpen(null)} report={report} organizationId={organizationId} tried={(fix?.attempts ?? (fix ? [fix] : [])).flatMap((a) => (a.status === "FAILED" && a.commitSha ? [a.commitSha] : []))} onDone={done} />
      <DeployDrawer opened={open === "deploy"} onClose={() => setOpen(null)} report={report} fix={fix} onDone={done} />
      <RecordInternalVerificationModal opened={open === "verify"} onClose={() => setOpen(null)} testerName={userName} onConfirm={async (att) => { await recordInternalVerification(report, organizationId, att); onChanged(); }} />
    </section>
  );
}
