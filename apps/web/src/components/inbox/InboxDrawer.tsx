"use client";

import { useRef, useState } from "react";
import { Drawer } from "@mantine/core";
import { Figure } from "@/components/figures/Figure";
import { Note, StatePanel } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { isLateNotice, noticeWords, type InboxAction, type InboxItem } from "@/lib/inbox-api";
import { shortTime } from "@/lib/report-words";
import type { Inbox } from "@/lib/use-inbox";
import styles from "./inbox.module.css";
import { LoadingLine } from "@/components/ui/Loading";

const FAR = 96;
const LIMIT = 180;
const AWAY_MS = 240;

/** Swipe right to mark read, left to archive. The same actions are buttons, for a mouse, keyboard or screen reader. */
function InboxRow({ item, onOpen, onAct }: { item: InboxItem; onOpen: () => void; onAct: (a: InboxAction) => void }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [dx, setDx] = useState(0);
  const [away, setAway] = useState<"left" | "right" | null>(null);
  const unread = !item.readAt;
  const archived = Boolean(item.archivedAt);
  const { title, text } = noticeWords(item);
  const canRead = unread && !archived;
  /** Slides the row out first, then changes the list. Reading or unreading leaves it where it is. */
  const act = (a: InboxAction) => {
    if (away) return;
    if (a === "read" || a === "unread" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return onAct(a);
    setAway(a === "unarchive" ? "right" : "left");
    setTimeout(() => onAct(a), AWAY_MS);
  };
  const end = () => {
    if (dx > FAR && canRead) act("read");
    if (dx < -FAR) act(archived ? "delete" : "archive");
    start.current = null;
    setDx(0);
  };
  return (
    <li className={styles.notice} data-unread={canRead ? "" : undefined} data-late={isLateNotice(item) ? "" : undefined} data-away={away ?? undefined}>
      <div className={styles.under} aria-hidden="true"><span>{canRead ? "Mark read" : ""}</span><span>{archived ? "Delete" : "Archive"}</span></div>
      <div
        className={styles.face}
        data-drag={dx && !away ? "" : undefined}
        style={{ transform: dx && !away ? `translateX(${dx}px)` : undefined }}
        onPointerDown={(e) => { if (e.pointerType !== "mouse" || e.button === 0) start.current = { x: e.clientX, y: e.clientY }; }}
        onPointerMove={(e) => {
          if (!start.current) return;
          const x = e.clientX - start.current.x;
          if (!dx && Math.abs(x) < 12) return;
          if (!dx && Math.abs(e.clientY - start.current.y) > Math.abs(x)) { start.current = null; return; }
          if (!dx) e.currentTarget.setPointerCapture?.(e.pointerId);
          setDx(Math.max(-LIMIT, Math.min(canRead ? LIMIT : 0, x)));
        }}
        onPointerUp={end}
        onPointerCancel={() => { start.current = null; setDx(0); }}
      >
        <span className={styles.dot} />
        <button type="button" className={styles.open} onClick={() => { if (!dx) onOpen(); }}><b>{title}{canRead && <span className="u-sr">, unread</span>}</b><small>{text} {shortTime(item.createdAt)}</small></button>
        <span className={styles.acts}>
          {!archived && <button type="button" className="u-iconbtn" aria-label={`Mark ${unread ? "read" : "unread"}: ${title}`} onClick={() => act(unread ? "read" : "unread")}><Icon name={unread ? "check" : "retry"} /></button>}
          <button type="button" className="u-iconbtn" aria-label={`${archived ? "Move back" : "Archive"}: ${title}`} onClick={() => act(archived ? "unarchive" : "archive")}><Icon name={archived ? "reply" : "archive"} /></button>
          <button type="button" className="u-iconbtn" aria-label={`Delete: ${title}`} onClick={() => act("delete")}><Icon name="trash" /></button>
        </span>
      </div>
    </li>
  );
}

export interface DeadlineLine { reportId: string; late: boolean; title: string; text: string }

export function InboxDrawer({ opened, onClose, inbox, deadlines = [], onOpenReport }: { opened: boolean; onClose: () => void; inbox: Inbox; deadlines?: DeadlineLine[]; onOpenReport: (reportId: string) => void }) {
  const { box, setBox, items, undo } = inbox;
  const go = (id: string) => { onOpenReport(id); onClose(); };
  return (
    <Drawer opened={opened} onClose={() => { inbox.clearUndo(); onClose(); }} position="right" size="md" title="Notifications">
      {deadlines.length > 0 && (
        <section className={styles.deadlines} aria-label="Deadlines">
          {deadlines.slice(0, 4).map((d) => <button key={d.reportId + d.text} type="button" data-late={d.late ? "" : undefined} onClick={() => go(d.reportId)}><Icon name="clock" /><span><b>{d.title}</b><small>{d.text}</small></span></button>)}
          {deadlines.length > 4 && <p className="u-sm u-soft">And {deadlines.length - 4} more in your reports.</p>}
        </section>
      )}
      <div className="u-row" style={{ justifyContent: "space-between" }}>
        <div className={`u-seg ${styles.boxes}`} data-box={box}><button type="button" aria-pressed={box === "inbox"} onClick={() => setBox("inbox")}>Inbox</button><button type="button" aria-pressed={box === "archive"} onClick={() => setBox("archive")}>Archived</button></div>
        {box === "inbox" && inbox.unread > 1 && <Button kind="plain" onClick={() => void inbox.readAll()}>Mark all read</Button>}
      </div>
      <div key={box} className={styles.slide} data-box={box}>
      {inbox.error && <div className={styles.problem}><Note kind="bad" title={inbox.error} action={<Button kind="quiet" onClick={() => void inbox.retry()}>Reload</Button>} /></div>}
      {!inbox.loaded && !inbox.error && <div className={styles.problem}><LoadingLine>Opening your notifications</LoadingLine></div>}
      {inbox.loaded && items.length === 0 && <div className={styles.problem}><StatePanel art={<Figure name="queue" width={220} />} title={box === "archive" ? "Nothing archived." : "You are up to date."} /></div>}
      {items.length > 0 && (
        <ul className={styles.notices}>
          {items.map((n) => <InboxRow key={n.id} item={n} onAct={(a) => void inbox.act(n.id, a)} onOpen={() => { if (!n.readAt) void inbox.act(n.id, "read"); if (n.reportId) go(n.reportId); }} />)}
        </ul>
      )}
      {inbox.hasMore && <div className={styles.problem}><Button kind="quiet" onClick={() => void inbox.more()}>Show older ones</Button></div>}
      </div>
      <p className={`u-sm u-soft ${styles.problem}`}>Archiving or deleting here changes only your own list, never a report or a deadline. Deleted ones are gone for good after a day.</p>
      {undo && <div className={`on-deep ${styles.undo}`} role="status"><span>{undo.text}</span><Button kind="deep" onClick={() => void inbox.takeBack()}>Undo</Button></div>}
    </Drawer>
  );
}
