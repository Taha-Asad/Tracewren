"use client";

import { useRef, useState } from "react";
import { Drawer } from "@mantine/core";
import { TrayEmpty } from "@/components/art/TrayEmpty";
import { StatePanel } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import type { Notice, NoticeMark, NoticeMarks } from "./notices";
import styles from "./shell.module.css";

const FAR = 96;

/** Swipe right to mark read, left to archive. The same actions are buttons, for a mouse, keyboard or screen reader. */
function NoticeRow({ notice, mark, onOpen, onMark }: { notice: Notice; mark?: NoticeMark; onOpen: () => void; onMark: (m: NoticeMark | null) => void }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [dx, setDx] = useState(0);
  const archived = mark === "archived";
  const end = () => {
    if (dx > FAR && !mark) onMark("read");
    if (dx < -FAR) onMark(archived ? "deleted" : "archived");
    start.current = null;
    setDx(0);
  };
  return (
    <li className={styles.notice} data-unread={mark ? undefined : ""} data-kind={notice.kind}>
      <div className={styles.under} aria-hidden="true"><span>{mark ? "" : "Mark read"}</span><span>{archived ? "Delete" : "Archive"}</span></div>
      <div
        className={styles.face}
        data-drag={dx ? "" : undefined}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined }}
        onPointerDown={(e) => { if (e.pointerType !== "mouse" || e.button === 0) start.current = { x: e.clientX, y: e.clientY }; }}
        onPointerMove={(e) => {
          if (!start.current) return;
          const x = e.clientX - start.current.x;
          if (!dx && Math.abs(x) < 12) return;
          if (!dx && Math.abs(e.clientY - start.current.y) > Math.abs(x)) { start.current = null; return; }
          if (!dx) e.currentTarget.setPointerCapture?.(e.pointerId);
          setDx(Math.max(-180, Math.min(mark ? 0 : 180, x)));
        }}
        onPointerUp={end}
        onPointerCancel={() => { start.current = null; setDx(0); }}
      >
        <span className={styles.dot} />
        <button type="button" className={styles.open} onClick={() => { if (!dx) onOpen(); }}><b>{notice.title}</b><small>{notice.text}</small></button>
        <span className={styles.acts}>
          {!mark && <button type="button" className="u-iconbtn" aria-label={`Mark read: ${notice.title}`} onClick={() => onMark("read")}><Icon name="check" /></button>}
          <button type="button" className="u-iconbtn" aria-label={`${archived ? "Move back" : "Archive"}: ${notice.title}`} onClick={() => onMark(archived ? "read" : "archived")}><Icon name={archived ? "reply" : "archive"} /></button>
          <button type="button" className="u-iconbtn" aria-label={`Delete: ${notice.title}`} onClick={() => onMark("deleted")}><Icon name="trash" /></button>
        </span>
      </div>
    </li>
  );
}

export function NoticesDrawer({ opened, onClose, notices, marks, onMarks, onOpenReport }: { opened: boolean; onClose: () => void; notices: Notice[]; marks: NoticeMarks; onMarks: (next: NoticeMarks) => void; onOpenReport: (reportId: string) => void }) {
  const [archivedTab, setArchivedTab] = useState(false);
  const [undo, setUndo] = useState<{ before: NoticeMarks; text: string } | null>(null);
  const inbox = notices.filter((n) => marks[n.id] !== "archived" && marks[n.id] !== "deleted");
  const archived = notices.filter((n) => marks[n.id] === "archived");
  const shown = archivedTab ? archived : inbox;
  const unread = inbox.filter((n) => !marks[n.id]);

  const set = (ids: string[], mark: NoticeMark | null) => {
    const next = { ...marks };
    for (const id of ids) if (mark) next[id] = mark; else delete next[id];
    if (mark === "archived" || mark === "deleted") setUndo({ before: marks, text: mark === "archived" ? "Archived." : "Deleted." });
    onMarks(next);
  };

  return (
    <Drawer opened={opened} onClose={() => { setUndo(null); onClose(); }} position="right" size="md" title="Notifications">
      <div className="u-row" style={{ justifyContent: "space-between" }}>
        <div className="u-seg"><button type="button" aria-pressed={!archivedTab} onClick={() => setArchivedTab(false)}>Inbox</button><button type="button" aria-pressed={archivedTab} onClick={() => setArchivedTab(true)}>Archived</button></div>
        {!archivedTab && unread.length > 1 && <Button kind="plain" onClick={() => set(unread.map((n) => n.id), "read")}>Mark all read</Button>}
      </div>
      {shown.length === 0 ? (
        <div style={{ marginTop: 18 }}><StatePanel art={<TrayEmpty width={220} />} title={archivedTab ? "Nothing archived." : "You are up to date."} /></div>
      ) : (
        <ul className={styles.notices}>
          {shown.map((n) => <NoticeRow key={n.id} notice={n} mark={marks[n.id]} onMark={(m) => set([n.id], m)} onOpen={() => { if (!marks[n.id]) set([n.id], "read"); onOpenReport(n.reportId); onClose(); }} />)}
        </ul>
      )}
      <p className="u-sm u-soft" style={{ marginTop: 18 }}>These come from your open reports. What you archive or delete here changes this browser only, never a report or a deadline.</p>
      {undo && <div className={`on-deep ${styles.undo}`} role="status"><span>{undo.text}</span><Button kind="deep" onClick={() => { onMarks(undo.before); setUndo(null); }}>Undo</Button></div>}
    </Drawer>
  );
}
