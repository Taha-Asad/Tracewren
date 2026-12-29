"use client";

import { useState } from "react";
import { Textarea } from "@mantine/core";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { shortDate } from "@/lib/report-words";
import { useKeySession, useSealed, type SealedText } from "../../key-session";
import type { DiscussionMessageItem, ReportItem } from "../../types";
import { sendReportMessage } from "../report-actions";
import styles from "../conversation.module.css";

type Lane = DiscussionMessageItem["lane"];

const LANES = {
  RESEARCHER_ORG: { name: "With the researcher", icon: "globe", title: "The researcher can read this", readers: "The researcher and every defender of this program can open what you write here.", empty: "No messages yet. A short reply that you have read the report goes a long way.", label: "Write to the researcher" },
  REVIEWER_INTERNAL: { name: "Team only", icon: "lock", title: "Only your team can read this", readers: "Only defenders of this program can open it. The researcher is never shown this side.", empty: "No team notes yet.", label: "Write to the team" },
} as const;

const fromResearcher = (m: DiscussionMessageItem) => m.senderActorType === "HUNTER" || m.senderActorType === "GUEST";
const nameOf = (m: DiscussionMessageItem) => (m.senderActorType === "GUEST" ? "The researcher" : m.senderName);
const clockOf = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); };

function Words({ sealed }: { sealed: SealedText }) {
  if (sealed.state === "plain") return <SafeMarkdown content={sealed.text} />;
  return <p className="u-soft">{sealed.state === "unreadable" ? "Not sealed to your key." : sealed.state === "opening" ? "Opening" : "Sealed."}</p>;
}

/** Messages as a transcript: a line per day, and the author once for each run of messages. */
function Transcript({ messages }: { messages: DiscussionMessageItem[] }) {
  const texts = useSealed(messages.map((m) => m.content));
  return (
    <div className={styles.transcript}>
      {messages.map((m, i) => {
        const before = messages[i - 1];
        const day = shortDate(m.createdAt);
        const newDay = day !== null && day !== shortDate(before?.createdAt);
        const same = !newDay && before !== undefined && nameOf(before) === nameOf(m) && before.senderActorType === m.senderActorType;
        return (
          <div key={m.id}>
            {newDay && <p className={styles.day}><span>{day}</span></p>}
            <article className={styles.message} data-same={same ? "" : undefined}>
              <header className={same ? "u-sr" : undefined}><strong>{nameOf(m)}</strong><span>{fromResearcher(m) ? "Researcher" : m.senderActorType === "SYSTEM" ? "Automatic" : "Your team"}</span></header>
              <time dateTime={Number.isNaN(Date.parse(m.createdAt)) ? undefined : m.createdAt}>{clockOf(m.createdAt)}</time>
              <div><Words sealed={texts[i]} /></div>
            </article>
          </div>
        );
      })}
    </div>
  );
}

/** FR-5.2: two separate lanes that never share a surface. The heading and the form both say who will read it. */
export function ConversationTab({ report, messages, failed, organizationId, canWrite, onSent }: { report: ReportItem; messages: DiscussionMessageItem[] | null; failed: boolean; organizationId: string; canWrite: boolean; onSent: () => void }) {
  const key = useKeySession();
  const [lane, setLane] = useState<Lane>("RESEARCHER_ORG");
  const [drafts, setDrafts] = useState<Record<Lane, string>>({ RESEARCHER_ORG: "", REVIEWER_INTERNAL: "" });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = (messages ?? []).filter((m) => m.lane === lane);
  const words = LANES[lane];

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
    <div className={styles.conversation}>
      <div className="u-seg" role="group" aria-label="Which conversation">
        {(Object.keys(LANES) as Lane[]).map((id) => <button key={id} type="button" disabled={sending} aria-pressed={lane === id} onClick={() => { setLane(id); setError(null); }}>{LANES[id].name}</button>)}
      </div>
      <section className={styles.lane} data-lane={lane === "REVIEWER_INTERNAL" ? "team" : "researcher"} aria-label={words.title}>
        <header className={styles.readers}><Icon name={words.icon} /><div><h2>{words.title}</h2><p>{words.readers}</p></div></header>
        <div className={styles.body}>
          {!key.unlocked && shown.length > 0 && <Note kind="lock" title="These messages are sealed." action={<Button kind="plain" onClick={key.askToUnlock}>Unlock</Button>} />}
          {messages === null && (failed ? <Note kind="bad" title="The messages could not be loaded">We keep trying every minute.</Note> : <p role="status" className="u-soft">Opening the conversation</p>)}
          {messages !== null && shown.length === 0 && <p className="u-soft">{words.empty}</p>}
          <Transcript messages={shown} />
        </div>
        {canWrite && (
          <form className={styles.compose} onSubmit={send}>
            <Textarea label={words.label} autosize minRows={3} value={drafts[lane]} disabled={sending} onChange={(e) => { const text = e.currentTarget.value; setDrafts((d) => ({ ...d, [lane]: text })); }} />
            {error && <Note kind="bad" title="Your message was not sent">{error}</Note>}
            <div className="u-row"><Button type="submit" icon="lock" busy={sending} disabled={sending || !drafts[lane].trim()}>{sending ? "Sealing" : "Seal and send"}</Button><span className="u-sm u-soft">Sealed on this device before it is sent.</span></div>
          </form>
        )}
      </section>
    </div>
  );
}
