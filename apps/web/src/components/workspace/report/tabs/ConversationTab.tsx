"use client";

import { useState } from "react";
import { Textarea } from "@mantine/core";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { shortTime } from "@/lib/report-words";
import { useKeySession, useSealed } from "../../key-session";
import type { DiscussionMessageItem, ReportItem } from "../../types";
import { sendReportMessage } from "../report-actions";
import styles from "../report.module.css";

type Lane = DiscussionMessageItem["lane"];

/** FR-5.2: two separate lanes. The composer always says who will read what is written. */
export function ConversationTab({ report, messages, failed, organizationId, canWrite, onSent }: { report: ReportItem; messages: DiscussionMessageItem[] | null; failed: boolean; organizationId: string; canWrite: boolean; onSent: () => void }) {
  const key = useKeySession();
  const [lane, setLane] = useState<Lane>("RESEARCHER_ORG");
  const [drafts, setDrafts] = useState<Record<Lane, string>>({ RESEARCHER_ORG: "", REVIEWER_INTERNAL: "" });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = (messages ?? []).filter((m) => m.lane === lane);
  const texts = useSealed(shown.map((m) => m.content));
  const internal = lane === "REVIEWER_INTERNAL";

  const send = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    if (sending || !drafts[lane].trim()) return;
    setSending(true);
    setError(null);
    try {
      await sendReportMessage({ report, organizationId, lane, text: drafts[lane] });
      setDrafts((d) => ({ ...d, [lane]: "" }));
      onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <section className={`u-panel ${styles.stack}`}>
      <div className="u-seg" style={{ justifySelf: "start" }}><button type="button" aria-pressed={!internal} onClick={() => { setLane("RESEARCHER_ORG"); setError(null); }}>With the researcher</button><button type="button" aria-pressed={internal} onClick={() => { setLane("REVIEWER_INTERNAL"); setError(null); }}>Team only</button></div>
      {!key.unlocked && shown.length > 0 && <Note kind="lock" title="These messages are sealed." action={<Button kind="plain" onClick={key.askToUnlock}>Unlock</Button>} />}
      {messages === null && (failed ? <Note kind="bad" title="The messages could not be loaded">We keep trying every minute.</Note> : <p role="status">Opening the conversation</p>)}
      {messages !== null && shown.length === 0 && <p className="u-soft">{internal ? "No team notes yet. The researcher never sees this side." : "No messages yet. A short reply that you have read the report goes a long way."}</p>}
      <div>
        {shown.map((m, i) => (
          <article key={m.id} className={styles.message}>
            <span><Icon name={m.senderActorType === "HUNTER" || m.senderActorType === "GUEST" ? "user" : "reply"} /></span>
            <div><strong>{m.senderActorType === "GUEST" ? "The researcher" : m.senderName}</strong><small>{shortTime(m.createdAt) ?? m.createdAt}</small>{texts[i].state === "plain" ? <SafeMarkdown content={texts[i].text ?? ""} /> : <p className="u-soft">{texts[i].state === "unreadable" ? "Not sealed to your key." : texts[i].state === "opening" ? "Opening" : "Sealed."}</p>}</div>
          </article>
        ))}
      </div>
      {canWrite && (
        <form className={styles.stack} onSubmit={send}>
          <Textarea label={internal ? "Write to the team" : "Write to the researcher"} description={internal ? "Only defenders of this program can open it." : "The researcher and every defender of this program can open it."} autosize minRows={3} value={drafts[lane]} onChange={(e) => { const text = e.currentTarget.value; setDrafts((d) => ({ ...d, [lane]: text })); }} />
          {error && <Note kind="bad" title="Your message was not sent">{error}</Note>}
          <div><Button type="submit" icon="lock" disabled={sending || !drafts[lane].trim()}>{sending ? "Sealing" : "Seal and send"}</Button></div>
        </form>
      )}
    </section>
  );
}
