"use client";

import { useEffect, useRef } from "react";

export interface LiveChange { kind: "REPORT" | "INBOX"; reportId: string | null }
type Listener = (change: LiveChange | null) => void;

/** Checked this often even while the stream is open: with several API servers a stream hears only its own. */
export const BACKUP_MS = 60_000;
const SETTLE_MS = 250;

interface Channel { source: EventSource | null; listeners: Set<Listener>; timer: ReturnType<typeof setInterval>; onVisible: () => void }
const channels = new Map<string, Channel>();

function open(key: string): Channel {
  const listeners = new Set<Listener>();
  const tell = (change: LiveChange | null) => listeners.forEach((l) => l(change));
  let source: EventSource | null = null;
  let opened = false;
  if (typeof EventSource !== "undefined") {
    source = new EventSource(`/api/v1/live${key ? `?orgId=${encodeURIComponent(key)}` : ""}`);
    // A second "ready" means the stream was cut and came back, so something may have been missed.
    source.addEventListener("ready", () => { if (opened) tell(null); opened = true; });
    source.addEventListener("change", (event) => {
      try {
        tell(JSON.parse((event as MessageEvent<string>).data) as LiveChange);
      } catch {
        tell(null);
      }
    });
  }
  const timer = setInterval(() => { if (document.visibilityState !== "hidden") tell(null); }, BACKUP_MS);
  const onVisible = () => { if (document.visibilityState === "visible") tell(null); };
  document.addEventListener("visibilitychange", onVisible);
  return { source, listeners, timer, onVisible };
}

function subscribe(key: string, listener: Listener): () => void {
  let channel = channels.get(key);
  if (!channel) channels.set(key, (channel = open(key)));
  channel.listeners.add(listener);
  return () => {
    channel.listeners.delete(listener);
    if (channel.listeners.size > 0) return;
    channel.source?.close();
    clearInterval(channel.timer);
    document.removeEventListener("visibilitychange", channel.onVisible);
    if (channels.get(key) === channel) channels.delete(key);
  };
}

/**
 * Runs `onChange` when the server says something changed (G-26), and once a minute as a backup. All hooks of a page
 * share one stream. `orgId` null means only the person's own changes; `enabled` false listens to nothing.
 */
export function useLive(orgId: string | null, onChange: () => void, { enabled = true, wants }: { enabled?: boolean; wants?: (change: LiveChange) => boolean } = {}) {
  const latest = useRef({ onChange, wants });
  useEffect(() => { latest.current = { onChange, wants }; });
  useEffect(() => {
    if (!enabled) return;
    let wait: ReturnType<typeof setTimeout> | null = null;
    const stop = subscribe(orgId ?? "", (change) => {
      if (change && latest.current.wants && !latest.current.wants(change)) return;
      wait ??= setTimeout(() => { wait = null; latest.current.onChange(); }, SETTLE_MS);
    });
    return () => { stop(); if (wait) clearTimeout(wait); };
  }, [orgId, enabled]);
}
