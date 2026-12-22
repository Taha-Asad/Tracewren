"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { changeNotice, loadInbox, readAllNotices, type InboxAction, type InboxBox, type InboxItem } from "./inbox-api";
import { useLive } from "./live";

const INVERSE: Partial<Record<InboxAction, InboxAction>> = { archive: "unarchive", unarchive: "archive", delete: "restore" };

interface View { key: string; items: InboxItem[]; hasMore: boolean; unread: number }

/**
 * FR-5.6: the person's server inbox. A change shows at once and is put back, with the reason, if the server refuses
 * it. `orgId` null lists every organization, which is what a researcher sees.
 */
export function useInbox(orgId: string | null, enabled = true) {
  const [box, setBox] = useState<InboxBox>("inbox");
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ id: string; action: InboxAction; text: string } | null>(null);
  const key = `${orgId ?? ""} ${box}`;
  // A list that was asked for before the latest change would bring the old state back.
  const turn = useRef(0);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const mine = ++turn.current;
    try {
      const page = await loadInbox(orgId, box);
      if (mine !== turn.current) return;
      setView({ key, ...page });
      setError(null);
    } catch (err) {
      if (mine === turn.current) setError(err instanceof Error ? err.message : "Your notifications could not be loaded.");
    }
  }, [enabled, orgId, box, key]);

  useEffect(() => {
    let live = true;
    queueMicrotask(() => { if (live) void refresh(); });
    return () => { live = false; };
  }, [refresh]);
  useLive(orgId, () => void refresh(), { enabled, wants: (c) => c.kind === "INBOX" });

  const current = view?.key === key ? view : null;

  const more = async () => {
    const last = current?.items.at(-1);
    if (!last) return;
    try {
      const page = await loadInbox(orgId, box, last.createdAt);
      setView((v) => v && v.key === key ? { ...v, hasMore: page.hasMore, items: [...v.items, ...page.items.filter((n) => !v.items.some((o) => o.id === n.id))] } : v);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Older notifications could not be loaded.");
    }
  };

  const act = async (id: string, action: InboxAction) => {
    const before = view;
    const now = new Date().toISOString();
    const leaves = action !== "read" && action !== "unread";
    setError(null);
    setView((v) => {
      if (!v) return v;
      const item = v.items.find((n) => n.id === id);
      const wasUnread = Boolean(item && !item.readAt && !item.archivedAt);
      const unread = v.unread + (action === "unread" && item?.readAt ? 1 : wasUnread && action !== "unread" ? -1 : 0);
      return { ...v, unread: Math.max(0, unread), items: leaves ? v.items.filter((n) => n.id !== id) : v.items.map((n) => (n.id === id ? { ...n, readAt: action === "read" ? now : null } : n)) };
    });
    turn.current += 1;
    try {
      await changeNotice(id, action);
      const back = INVERSE[action];
      setUndo(back ? { id, action: back, text: action === "archive" ? "Archived." : action === "delete" ? "Deleted." : "Moved to the inbox." } : null);
      if (leaves) await refresh();
    } catch (err) {
      setView(before);
      setError(err instanceof Error ? err.message : "The notification was not changed.");
    }
  };

  const takeBack = async () => {
    if (!undo) return;
    const { id, action } = undo;
    setUndo(null);
    try {
      await changeNotice(id, action);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "It could not be undone.");
    }
  };

  const readAll = async () => {
    try {
      await readAllNotices(orgId);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "They were not marked as read.");
    }
  };

  return { box, setBox, loaded: current !== null, items: current?.items ?? [], hasMore: current?.hasMore ?? false, unread: current?.unread ?? view?.unread ?? 0, error, undo, clearUndo: () => setUndo(null), act, takeBack, readAll, more, retry: refresh };
}
export type Inbox = ReturnType<typeof useInbox>;
