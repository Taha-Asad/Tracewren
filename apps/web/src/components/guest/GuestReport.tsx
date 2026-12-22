"use client";

import { useState } from "react";
import { PasswordInput, Textarea, TextInput } from "@mantine/core";
import { Barrier } from "@/components/art/Barrier";
import { VerifiedFix } from "@/components/art/VerifiedFix";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { Note, Severity, severityOf, StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Track } from "@/components/ui/Track";
import { isArmoredPgpMessage } from "@/lib/openpgp-v6";
import { readableReportBody } from "@/lib/report-body";
import { isClosed, problemKind, shortDate, shortTime, stateWords, trackOf } from "@/lib/report-words";
import { useGuestReport } from "./use-guest-report";
import styles from "./guest.module.css";

type Guest = ReturnType<typeof useGuestReport>;

/** By hand, for people who kept the token or key themselves. Everyone else uses the recovery file. */
function ManualAccess({ g }: { g: Guest }) {
  return (
    <details>
      <summary className="u-link" style={{ cursor: "pointer" }}>Enter the link token or key by hand</summary>
      <div className={styles.stack} style={{ paddingTop: 12 }}>
        <TextInput label="Private link token" value={g.accessToken} onChange={(e) => g.setAccessToken(e.currentTarget.value)} autoComplete="off" spellCheck={false} />
        <Textarea label="Private key" autosize minRows={3} maxRows={6} value={g.privateKeyArmored} onChange={(e) => g.setPrivateKeyArmored(e.currentTarget.value)} spellCheck={false} />
        <Button kind="quiet" disabled={g.loading || !g.accessToken.trim()} onClick={() => void g.loadReport(g.accessToken)}>{g.loading ? "Opening" : "Open with this token"}</Button>
      </div>
    </details>
  );
}

function RetestCard({ g }: { g: Guest }) {
  const [saw, setSaw] = useState<"fixed" | "still" | null>(null);
  const fix = g.report!.remediations?.[0];
  if (!fix) return null;
  const version = fix.deployedVersion || "the fix";
  return (
    <section className={`u-panel ${styles.stack}`}>
      <h2 style={{ fontSize: "var(--type-h3)" }}>Your turn: does {version} fix it?</h2>
      <p className="u-soft">Run your original steps again{fix.deploymentEnv ? ` against ${fix.deploymentEnv.toLowerCase()}` : ""}, then say what you saw. Your answer is signed with your key.</p>
      <fieldset className={styles.choice}>
        <legend className="u-sr">Result of your retest</legend>
        <label><input type="radio" name="retest" checked={saw === "fixed"} onChange={() => setSaw("fixed")} /><strong>It is fixed</strong><small>I could not reproduce it</small></label>
        <label><input type="radio" name="retest" checked={saw === "still"} onChange={() => setSaw("still")} /><strong>It still happens</strong><small>I could reproduce it again</small></label>
      </fieldset>
      <Textarea label="What did you see?" required autosize minRows={3} value={g.retestNotes} onChange={(e) => g.setRetestNotes(e.currentTarget.value)} />
      <Button
        size="lg"
        icon="lock"
        disabled={g.mutating || !saw || !g.retestNotes.trim() || !g.unlocked}
        onClick={() => void g.executeSignedMutation(saw === "fixed" ? "VERIFIED_RESEARCHER" : "RETEST_FAILED", { remediationRecordId: fix.id, plaintextBody: g.retestNotes.trim() })}
      >
        {g.mutating ? "Sending" : "Sign and send"}
      </Button>
      {!g.unlocked && <p className="u-sm u-soft">Unlock the report first.</p>}
    </section>
  );
}

function Withdraw({ g }: { g: Guest }) {
  const [asking, setAsking] = useState(false);
  if (isClosed(g.report!.state) || !["NEW", "TRIAGING"].includes(g.report!.state)) return null;
  if (!asking) return <Button kind="plain" onClick={() => setAsking(true)}>Withdraw this report</Button>;
  return (
    <Note kind="wait" title="Withdraw it for good?">
      <p>The team stops working on it, and nobody can reopen it.</p>
      <div className="u-row" style={{ marginTop: 12 }}>
        <Button kind="danger" disabled={g.mutating || !g.unlocked} onClick={() => void g.executeSignedMutation("WITHDRAW_REPORT")}>Withdraw it</Button>
        <Button kind="quiet" onClick={() => setAsking(false)}>Keep it</Button>
      </div>
      {!g.unlocked && <p style={{ marginTop: 8 }}>Unlock the report first. Withdrawing is signed with your key.</p>}
    </Note>
  );
}

const NEXT: Record<string, [string, string]> = {
  NEW: ["The team has your report.", "Someone will read it and reply here."],
  TRIAGING: ["Someone is reading it.", "They may ask you a question here."],
  NEED_MORE_INFO: ["They asked you a question.", "Answer in the conversation. If nobody answers within 14 days, the report can close."],
  ACCEPTED: ["They are working on a fix.", "You will be asked to test it when it is live."],
  FIX_PROPOSED: ["A fix is linked.", "It is not live yet. You will be asked to test it when it is."],
};

export function GuestReport() {
  const g = useGuestReport();
  const { report } = g;

  if (!g.ready || (g.loading && !report)) return <p role="status" className="u-panel">Opening your report</p>;

  if (!report) {
    return (
      <>
        <StatePanel as="h1" art={<Barrier width={400} />} title={g.error ? "This private link does not open anything." : "This page needs your private link."} actions={<ButtonLink href="/report/restore">Use recovery file</ButtonLink>}>
          {g.error ? "It may have been replaced when you restored access, or part of it was cut off. Your recovery file still works." : "Open your recovery file and we bring you straight back here."}
        </StatePanel>
        <div style={{ marginTop: 20, maxWidth: 640 }}>
          {g.error && <p className="u-sm u-soft">Details: {g.error}</p>}
          <ManualAccess g={g} />
        </div>
      </>
    );
  }

  const failed = (report.remediations ?? []).filter((r) => r.status === "FAILED").length;
  const fix = report.remediations?.[0];
  const sealedTitle = isArmoredPgpMessage(report.titleCiphertext) && !g.decryptedTitle;
  const title = g.decryptedTitle ?? (sealedTitle ? problemKind(report.operationalLabel) : report.titleCiphertext);
  const body = g.decryptedBody ?? (isArmoredPgpMessage(report.encryptedPayload) ? null : report.encryptedPayload);
  const verified = report.state === "VERIFIED_RESEARCHER" || report.state === "VERIFIED_INTERNAL";
  const next = NEXT[report.state];

  return (
    <div data-testid="guest-report-view">
      <section className={styles.head}>
        <div className={styles.title}>
          <div>
            <h1>{title}</h1>
            <div className={styles.meta}><span className="u-mono">{report.displayId || g.reportId.slice(0, 8)}</span>{report.assetScope && <span className="u-break">{report.assetScope}</span>}{shortDate(report.createdAt) && <span>Reported {shortDate(report.createdAt)}</span>}</div>
          </div>
          <Severity level={severityOf(report.cvssScore == null ? null : Number(report.cvssScore))} score={report.cvssScore == null ? null : Number(report.cvssScore)} />
        </div>
        <Track {...trackOf(report.state, failed)} notes={[shortDate(report.createdAt), null, fix?.deployedVersion, null, isClosed(report.state) ? stateWords(report.state) : null]} />
      </section>

      {g.error && <div style={{ marginBottom: 20 }}><Note kind="bad" title="That did not go through">{g.error}</Note></div>}
      {g.statusMessage && <div style={{ marginBottom: 20 }}><Note kind="ok" title={g.statusMessage} /></div>}

      <div className={styles.cols}>
        <div>
          {!g.unlocked && (
            <form className={`u-panel ${styles.stack}`} onSubmit={(e) => { e.preventDefault(); void g.handleDecryptAll(); }}>
              <h2 style={{ fontSize: "var(--type-h3)" }}>Unlock to read it</h2>
              <p className="u-soft">{g.privateKeyArmored ? "Your key is in this browser. The passphrase you chose for the recovery file opens it." : "Your key is not in this browser. Open your recovery file, or paste the key below."}</p>
              <PasswordInput label="Recovery passphrase" value={g.passphrase} onChange={(e) => g.setPassphrase(e.currentTarget.value)} autoComplete="off" />
              <div className="u-row"><Button type="submit" size="lg" icon="unlock" disabled={!g.privateKeyArmored.trim() || !g.passphrase}>Unlock</Button>{!g.privateKeyArmored && <ButtonLink size="lg" kind="quiet" href="/report/restore">Use recovery file</ButtonLink>}</div>
              <ManualAccess g={g} />
            </form>
          )}
          {verified && (
            <StatePanel art={<VerifiedFix width={320} />} title={report.state === "VERIFIED_RESEARCHER" ? "Fixed, and you proved it." : "Fixed, checked by the team."}>
              {report.state === "VERIFIED_RESEARCHER" ? "Your signed result is part of the record." : "The team tested the live version themselves. If it still happens for you, tell them below."}
            </StatePanel>
          )}
          {report.state === "RETEST_PENDING" && <RetestCard g={g} />}
          <section className={`u-panel ${styles.stack}`}>
            <h2 style={{ fontSize: "var(--type-h3)" }}>Conversation</h2>
            {(report.discussions ?? []).length === 0 && <p className="u-soft">No messages yet.</p>}
            <div>
              {(report.discussions ?? []).map((msg) => {
                const mine = msg.senderActorType === "HUNTER" || msg.senderActorType === "GUEST";
                const text = g.decryptedComments[msg.id] ?? (isArmoredPgpMessage(msg.encryptedBody) ? null : msg.encryptedBody);
                return (
                  <article key={msg.id} className={styles.message}>
                    <span><Icon name={mine ? "user" : "reply"} /></span>
                    <div><strong>{mine ? "You" : msg.senderActorType === "SYSTEM" ? "System" : "The team"}</strong><small>{shortTime(msg.createdAt)}</small>{text === null ? <p className="u-soft">Sealed. Unlock to read.</p> : <SafeMarkdown content={text} />}</div>
                  </article>
                );
              })}
            </div>
            {report.state !== "WITHDRAWN" && (
              <>
                <Textarea label="Write to the team" autosize minRows={3} value={g.commentText} onChange={(e) => g.setCommentText(e.currentTarget.value)} />
                <div className="u-row"><Button kind="quiet" icon="lock" disabled={g.mutating || !g.commentText.trim()} onClick={() => void g.executeSignedMutation("POST_COMMENT", { plaintextBody: g.commentText.trim() })}>{g.mutating ? "Sending" : "Send"}</Button><span className="u-sm u-soft">Sealed to the team and signed by you.</span></div>
              </>
            )}
          </section>
          {body && <section className={`u-panel ${styles.stack}`}><h2 style={{ fontSize: "var(--type-h3)" }}>What you reported</h2><SafeMarkdown content={readableReportBody(body)} /></section>}
        </div>
        <div>
          {next && <section className="u-panel u-stack"><h2 style={{ fontSize: "var(--type-h4)" }}>{next[0]}</h2><p className="u-soft">{next[1]}</p></section>}
          <section className={styles.side}>
            <h2 style={{ fontSize: "var(--type-ui)" }}>Your access</h2>
            <p className="u-sm u-soft">This tab holds your private link. When you close it, come back with your recovery file.</p>
            <Button kind="quiet" icon="retry" disabled={g.mutating || !g.privateKeyArmored.trim() || !g.passphrase} onClick={() => void g.handleRotateToken()}>Replace my private link</Button>
            <p className="u-sm u-soft">Do this if someone else may have seen the link. The old one stops working at once.</p>
            <Withdraw g={g} />
          </section>
        </div>
      </div>
    </div>
  );
}
