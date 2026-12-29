"use client";

import { useCallback, useEffect, useState } from "react";
import { useLive } from "@/lib/live";
import { fetchAuditEvents, type AuditEvent } from "../audit-api";
import { fetchServerDiscussions, fetchServerRemediation } from "../storage";
import type { DiscussionMessageItem } from "../types";
import type { Remediation } from "./report-actions";

interface Detail { uuid: string; messages: DiscussionMessageItem[] | null; fix: Remediation | null; fixFailed: boolean; events: AuditEvent[] | null; eventsError: string | null }

/** Everything the open report needs beyond its list row, refreshed while it is on screen. */
export function useReportDetail(uuid: string | undefined, organizationId: string) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const load = useCallback(async (): Promise<Detail | null> => {
    if (!uuid) return null;
    const [messages, fix, history] = await Promise.all([
      fetchServerDiscussions(uuid),
      fetchServerRemediation(uuid),
      fetchAuditEvents(organizationId, uuid).then((events) => ({ events, eventsError: null }), (err: unknown) => ({ events: null, eventsError: err instanceof Error ? err.message : "The history could not be loaded." })),
    ]);
    return { uuid, messages, fix: fix && typeof fix.attemptNo === "number" ? (fix as unknown as Remediation) : null, fixFailed: fix === undefined, ...history };
  }, [uuid, organizationId]);

  const refresh = useCallback(async () => { const next = await load(); if (next) setDetail(next); }, [load]);
  useEffect(() => {
    let live = true;
    const tick = () => void load().then((next) => { if (live && next) setDetail(next); });
    tick();
    return () => { live = false; };
  }, [load]);
  useLive(organizationId, () => void refresh(), { enabled: Boolean(uuid), wants: (c) => c.kind === "REPORT" && (!c.reportId || c.reportId === uuid) });

  const current = detail && detail.uuid === uuid ? detail : null;
  return { messages: current?.messages ?? null, messagesFailed: Boolean(current && current.messages === null), loaded: current !== null, fix: current?.fix ?? null, fixFailed: current?.fixFailed ?? false, events: current?.events ?? null, eventsError: current?.eventsError ?? null, refresh };
}
