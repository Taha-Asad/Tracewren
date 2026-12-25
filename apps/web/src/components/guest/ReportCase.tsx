"use client";

import { useState, type ReactNode } from "react";
import { Textarea, TextInput } from "@mantine/core";
import { Figure } from "@/components/figures/Figure";
import { SealedFiles } from "@/components/files/SealedFiles";
import { isFromResearcher } from "@/lib/attachments-client";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { Note, Pairs, Severity, severityOf, StatePanel } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Track } from "@/components/ui/Track";
import { useKeySession, useSealed, type SealedText } from "@/components/workspace/key-session";
import { readableReportBody } from "@/lib/report-body";
import { isClosed, problemKind, shortDate, shortTime, stateWords, trackOf } from "@/lib/report-words";
import type { ResearcherCase, ResearcherReport } from "./researcher-report";
import styles from "./guest.module.css";

const NEXT: Record<string, [string, string]> = {
  NEW: ["The team has your report.", "Someone will read it and reply here."],
  TRIAGING: ["Someone is reading it.", "They may ask you a question here."],
  NEED_MORE_INFO: ["They asked you a question.", "Answer in the conversation."],
  ACCEPTED: ["They are working on a fix.", "You will be asked to test it when it is live."],
  FIX_PROPOSED: ["A fix is linked.", "It is not live yet. You will be asked to test it when it is."],
};
const FIX_WORDS: Record<string, string> = { PROPOSED: "Not live yet", DEPLOYED: "Live, waiting for a test", VERIFIED: "Tested and fixed", FAILED: "Tested, still broken", SUPERSEDED: "Cancelled" };

const number = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? null : Number(v));

function Words({ sealed }: { sealed: SealedText }) {
  if (sealed.state === "plain") return <SafeMarkdown content={sealed.text} />;
  return <p className="u-soft">{sealed.state === "opening" ? "Opening" : sealed.state === "unreadable" ? "Not sealed to the key you opened." : "Sealed. Unlock to read."}</p>;
}

function RetestCard({ c, unlocked }: { c: ResearcherCase; unlocked: boolean }) {
  const [saw, setSaw] = useState<"fixed" | "still" | null>(null);
  const [notes, setNotes] = useState("");
  const fix = c.report.remediations?.[0];
  if (!fix) return null;
  const until = shortDate(c.report.retestTimeoutDue);
  return (
    <section className={`u-panel ${styles.stack}`}>
      <h2 style={{ fontSize: "var(--type-h3)" }}>Your turn: does {fix.deployedVersion || "the fix"} fix it?</h2>
      <p className="u-soft">Run your original steps again{fix.deploymentEnv ? ` against ${fix.deploymentEnv.toLowerCase()}` : ""}, then say what you saw.{until ? ` You have until ${until}.` : ""}</p>
      <fieldset className={styles.choice}>
        <legend className="u-sr">Result of your retest</legend>
        <label><input type="radio" name="retest" checked={saw === "fixed"} onChange={() => setSaw("fixed")} /><strong>It is fixed</strong><small>I could not reproduce it</small></label>
        <label><input type="radio" name="retest" checked={saw === "still"} onChange={() => setSaw("still")} /><strong>It still happens</strong><small>I could reproduce it again</small></label>
      </fieldset>
      <Textarea label="What did you see?" required autosize minRows={3} value={notes} onChange={(e) => setNotes(e.currentTarget.value)} />
      <Button size="lg" icon="lock" disabled={c.busy || !saw || !notes.trim() || !unlocked} onClick={() => void c.act(saw === "fixed" ? "VERIFIED_RESEARCHER" : "RETEST_FAILED", { remediationRecordId: fix.id, text: notes })}>{c.busy ? "Sending" : "Seal and send"}</Button>
      {!unlocked && <p className="u-sm u-soft">Unlock the report first.</p>}
    </section>
  );
}

function Withdraw({ c, unlocked }: { c: ResearcherCase; unlocked: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!["NEW", "TRIAGING"].includes(c.report.state)) return null;
  if (!asking) return <Button kind="plain" onClick={() => setAsking(true)}>Withdraw this report</Button>;
  return (
    <Note kind="wait" title="Withdraw it for good?">
      <p>The team stops working on it, and nobody can reopen it.</p>
      <div className="u-row" style={{ marginTop: 12 }}>
        <Button kind="danger" disabled={c.busy || !unlocked} onClick={() => void c.act("WITHDRAW_REPORT")}>Withdraw it</Button>
        <Button kind="quiet" onClick={() => setAsking(false)}>Keep it</Button>
      </div>
      {!unlocked && <p style={{ marginTop: 8 }}>Unlock the report first.</p>}
    </Note>
  );
}

function Credit({ c, unlocked }: { c: ResearcherCase; unlocked: boolean }) {
  const [name, setName] = useState("");
  const credit = c.report.acknowledgment;
  if (credit) {
    return (
      <section className={styles.side}>
        <h2 style={{ fontSize: "var(--type-ui)" }}>Public credit</h2>
        <p className="u-sm u-soft">{credit.status === "PUBLISHED" ? <>You are thanked as <strong>{credit.displayName}</strong> on the program page.</> : credit.status === "REQUESTED" ? <>You asked to be thanked as <strong>{credit.displayName}</strong>. The program decides.</> : "The program chose not to publish a thank you."}</p>
      </section>
    );
  }
  return (
    <form className={styles.side} onSubmit={(e) => { e.preventDefault(); void c.act("REQUEST_CREDIT", { creditName: name }); }}>
      <h2 style={{ fontSize: "var(--type-ui)" }}>Want to be thanked in public?</h2>
      <p className="u-sm u-soft">The program can list you on its page. This name is public, so use a handle if you prefer.</p>
      <TextInput w="100%" label="Name to show" value={name} onChange={(e) => setName(e.currentTarget.value)} maxLength={60} autoComplete="nickname" />
      <Button kind="quiet" type="submit" disabled={c.busy || name.trim().length < 2 || !unlocked}>Ask to be listed</Button>
    </form>
  );
}

function Conversation({ c, unlocked }: { c: ResearcherCase; unlocked: boolean }) {
  const [draft, setDraft] = useState("");
  const messages = c.report.messages ?? [];
  const texts = useSealed(messages.map((m) => m.encryptedBody));
  const asked = c.report.state === "NEED_MORE_INFO";
  return (
    <section className={`u-panel ${styles.stack}`} aria-label="Conversation">
      <h2 style={{ fontSize: "var(--type-h3)" }}>Conversation</h2>
      {messages.length === 0 && <p className="u-soft">No messages yet.</p>}
      <div>
        {messages.map((m, i) => {
          const mine = m.senderActorType === "HUNTER" || m.senderActorType === "GUEST";
          return (
            <article key={m.id} className={styles.message}>
              <span><Icon name={mine ? "user" : "reply"} /></span>
              <div><strong>{mine ? "You" : m.senderActorType === "SYSTEM" ? "System" : "The team"}</strong><small>{shortTime(m.createdAt)}</small><Words sealed={texts[i]} /></div>
            </article>
          );
        })}
      </div>
      {c.report.state !== "WITHDRAWN" && (
        <form className={styles.stack} onSubmit={(e) => { e.preventDefault(); void c.act("POST_COMMENT", { text: draft }).then((sent) => { if (sent) setDraft(""); }); }}>
          <Textarea label={asked ? "Your answer" : "Write to the team"} autosize minRows={3} value={draft} onChange={(e) => setDraft(e.currentTarget.value)} />
          <div className="u-row"><Button type="submit" kind={asked ? "primary" : "quiet"} icon="lock" disabled={c.busy || !draft.trim() || !unlocked}>{c.busy ? "Sending" : "Send"}</Button><span className="u-sm u-soft">{unlocked ? "Sealed to the team and to your own key." : "Unlock the report first."}</span></div>
        </form>
      )}
    </section>
  );
}

/** What the team said about the score and why, each time it changed. */
function Scores({ report }: { report: ResearcherReport }) {
  const history = report.cvssHistory ?? [];
  const reasons = useSealed(history.map((h) => h.explanationCiphertext));
  if (history.length === 0) return null;
  return (
    <section className={`u-panel ${styles.stack}`} aria-label="Score">
      <h2 style={{ fontSize: "var(--type-h3)" }}>How the team scored it</h2>
      {history.map((h, i) => {
        const score = Number(h.newScore);
        return <div key={h.id} className={styles.score}><div><Severity level={severityOf(score)} score={score} /><small>{shortDate(h.createdAt)}</small></div><Words sealed={reasons[i]} /></div>;
      }).reverse()}
    </section>
  );
}

function Fixes({ report }: { report: ResearcherReport }) {
  const fixes = report.remediations ?? [];
  if (fixes.length === 0) return null;
  return (
    <section className={styles.side}>
      <h2 style={{ fontSize: "var(--type-ui)" }}>{fixes.length === 1 ? "The fix" : "Fixes so far"}</h2>
      <Pairs rows={fixes.map((f) => [`Attempt ${f.attemptNo}`, <span key={f.id}>{FIX_WORDS[f.status] ?? f.status}{f.deployedVersion ? `, ${f.deployedVersion}` : ""}</span>])} />
    </section>
  );
}

export interface ReportCaseProps {
  c: ResearcherCase;
  /** The form that opens the key, shown until it is open. */
  unlock: ReactNode;
  /** What only this kind of visitor needs in the side column. */
  access?: ReactNode;
}

/** The researcher's page for one report, the same with a private link and with an account. */
export function ReportCase({ c, unlock, access }: ReportCaseProps) {
  const key = useKeySession();
  const { report } = c;
  const [title, body, rejection] = useSealed([report.titleCiphertext, report.encryptedPayload, report.rejectionReasonCiphertext]);
  const failed = (report.remediations ?? []).filter((r) => r.status === "FAILED").length;
  const closed = isClosed(report.state);
  const verified = report.state === "VERIFIED_RESEARCHER" || report.state === "VERIFIED_INTERNAL";
  const next = NEXT[report.state];
  const score = number(report.cvssScore);
  const answerBy = report.state === "NEED_MORE_INFO" ? shortDate(report.infoTimeoutDue) : null;
  const focusUnlock = () => document.getElementById("unlock")?.scrollIntoView({ behavior: "smooth", block: "center" });

  return (
    <div data-testid="guest-report-view">
      <section className={styles.head}>
        <div className={styles.title}>
          <div>
            <h1>{title.text || problemKind(report.operationalLabel)}</h1>
            <div className={styles.meta}><span className="u-mono">{report.displayId || report.id.slice(0, 8)}</span>{report.program.name && <span>{report.program.name}</span>}{report.assetScope && <span className="u-break">{report.assetScope}</span>}{shortDate(report.createdAt) && <span>Reported {shortDate(report.createdAt)}</span>}</div>
          </div>
          <Severity level={severityOf(score)} score={score} suggested={score !== null && (report.cvssHistory ?? []).length === 0} />
        </div>
        <Track {...trackOf(report.state, failed)} notes={[shortDate(report.createdAt), null, report.remediations?.[0]?.deployedVersion, null, closed ? stateWords(report.state) : null]} />
      </section>

      {c.error && <div style={{ marginBottom: 20 }}><Note kind="bad" title="That did not go through">{c.error}</Note></div>}
      {c.notice && <div style={{ marginBottom: 20 }}><Note kind="ok" title={c.notice} /></div>}

      <div className={styles.cols}>
        <div>
          {!key.unlocked && <div id="unlock">{unlock}</div>}
          {verified && (
            <StatePanel art={<Figure name="verified" width={260} />} title={report.state === "VERIFIED_RESEARCHER" ? "Fixed, and you proved it." : "Fixed, checked by the team."}>
              {report.state === "VERIFIED_RESEARCHER" ? "Your result is part of the record." : "The team tested the live version themselves. If it still happens for you, tell them below."}
            </StatePanel>
          )}
          {closed && !verified && <Note kind="info" title={`${stateWords(report.state)}.`}>{report.rejectionReasonCiphertext ? <Words sealed={rejection} /> : report.state === "WITHDRAWN" ? "You withdrew this report." : "If you think this is wrong, tell the team in the conversation."}</Note>}
          {report.state === "RETEST_PENDING" && <RetestCard key={report.remediations?.[0]?.id} c={c} unlocked={key.unlocked} />}
          <Conversation c={c} unlocked={key.unlocked} />
          <SealedFiles
            list={c.listFiles} version={report.updatedAt} onLocked={focusUnlock}
            groups={[
              { id: "mine", title: "Your proof files", readers: "You and the team can open these.", match: isFromResearcher, empty: "You have not added any files.", add: closed ? undefined : [{ label: "Add a file", run: c.addFile }] },
              { id: "team", title: "Files from the team", match: (f) => !isFromResearcher(f) },
            ]}
          />
          {body.state === "plain" && body.text && <section className={`u-panel ${styles.stack}`}><h2 style={{ fontSize: "var(--type-h3)" }}>What you reported</h2><SafeMarkdown content={readableReportBody(body.text)} /></section>}
          <Scores report={report} />
        </div>
        <div>
          {next && <section className="u-panel u-stack"><h2 style={{ fontSize: "var(--type-h4)" }}>{next[0]}</h2><p className="u-soft">{next[1]}{answerBy && ` If nobody answers by ${answerBy}, the report can close.`}</p></section>}
          <Fixes report={report} />
          {verified && <Credit c={c} unlocked={key.unlocked} />}
          {access}
          <Withdraw c={c} unlocked={key.unlocked} />
        </div>
      </div>
    </div>
  );
}
