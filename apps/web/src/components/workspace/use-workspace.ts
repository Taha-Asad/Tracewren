"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { clearCachedAuthUser, setCachedAuthUser } from "@/lib/auth-session-cache";
import { resolveInitialOrgId } from "@/app/workspace/workspace-helpers";
import { useLive } from "@/lib/live";
import { fetchServerDefenders, fetchServerPrograms, fetchServerReports, searchServerReports } from "./storage";
import type { Membership, ProgramItem, ReportItem, TriageMemberItem, UserProfile } from "./types";

export type Session = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; user: UserProfile; memberships: Membership[] };

/** Who is signed in and which workspace is open. Signed-out visitors go to the sign-in page. */
export function useSession() {
  const [session, setSession] = useState<Session>({ status: "loading" });
  const [orgId, setOrgId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    fetch("/api/auth/me", { credentials: "include" })
      .then(async (res) => {
        if (res.status === 401) {
          clearCachedAuthUser();
          window.location.replace("/auth/login");
          return;
        }
        if (!res.ok) throw new Error(`The server answered with ${res.status}.`);
        const data = (await res.json()) as { user: UserProfile; memberships?: Membership[] };
        if (!live) return;
        const memberships = Array.isArray(data.memberships) ? data.memberships : [];
        setCachedAuthUser(data.user);
        setSession({ status: "ready", user: data.user, memberships });
        setOrgId(resolveInitialOrgId(memberships, data.user.id, window.location.search));
      })
      .catch((err: unknown) => {
        if (live) setSession({ status: "error", message: err instanceof Error ? err.message : "Check your connection." });
      });
    return () => { live = false; };
  }, [attempt]);

  const userId = session.status === "ready" ? session.user.id : null;
  const switchOrg = useCallback((id: string) => {
    setOrgId(id);
    if (userId) window.localStorage.setItem(`bbt_active_org_${userId}`, id);
  }, [userId]);
  const signOut = useCallback(async () => {
    clearCachedAuthUser();
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    } finally {
      window.location.href = "/auth/login";
    }
  }, []);
  const retry = useCallback(() => { setSession({ status: "loading" }); setAttempt((n) => n + 1); }, []);
  const onMfa = useCallback(() => setSession((s) => s.status === "ready" ? { ...s, user: { ...s.user, mfaEnabled: true } } : s), []);
  const org = session.status === "ready" ? session.memberships.find((m) => m.organizationId === orgId) ?? null : null;
  return { session, org, switchOrg, signOut, retry, onMfa };
}

interface Lists { orgId: string; reports: ReportItem[] | null; total: number; programs: ProgramItem[] | null; people: TriageMemberItem[] | null; loaded: boolean }

/** The open workspace's lists. The server is the only source; null means a list could not be loaded. */
export function useWorkspaceData(org: Membership | null) {
  const orgId = org?.organizationId ?? null;
  const slug = org?.organizationSlug ?? null;
  const [lists, setLists] = useState<Lists | null>(null);

  const refresh = useCallback(async () => {
    if (!orgId) return;
    const [reports, programs, people] = await Promise.all([fetchServerReports(orgId), fetchServerPrograms(orgId, slug), fetchServerDefenders(orgId, slug)]);
    setLists((prev) => {
      const last = prev?.orgId === orgId ? prev : null;
      return { orgId, loaded: true, reports: reports?.items ?? last?.reports ?? null, total: reports?.total ?? last?.total ?? 0, programs: programs ?? last?.programs ?? null, people: people ?? last?.people ?? null };
    });
  }, [orgId, slug]);

  useEffect(() => {
    let live = true;
    queueMicrotask(() => { if (live) void refresh(); });
    return () => { live = false; };
  }, [refresh]);
  useLive(orgId, () => void refresh(), { enabled: Boolean(orgId), wants: (c) => c.kind === "REPORT" });

  /** Brings in one report the lists do not hold, which only happens in a very large workspace. */
  const findReport = useCallback(async (id: string) => {
    if (!orgId) return;
    const found = await searchServerReports(orgId, id);
    if (found.length) setLists((prev) => prev && prev.orgId === orgId ? { ...prev, reports: [...(prev.reports ?? []), ...found.filter((r) => !prev.reports?.some((o) => o.uuid === r.uuid))] } : prev);
  }, [orgId]);

  const patchReport = useCallback((uuid: string, change: Partial<ReportItem>) => {
    setLists((prev) => prev && { ...prev, reports: prev.reports?.map((r) => (r.uuid === uuid ? { ...r, ...change } : r)) ?? null });
  }, []);

  // Never show one workspace's lists under another's name while the new ones load.
  const current = lists && lists.orgId === orgId ? lists : null;
  return useMemo(() => ({
    loaded: current?.loaded ?? false,
    reports: current?.reports ?? [],
    reportsTotal: current?.total ?? 0,
    reportsFailed: Boolean(current?.loaded && current.reports === null),
    programs: current?.programs ?? [],
    programsFailed: Boolean(current?.loaded && current.programs === null),
    people: current?.people ?? [],
    peopleFailed: Boolean(current?.loaded && current.people === null),
    refresh, patchReport, findReport,
  }), [current, refresh, patchReport, findReport]);
}
export type WorkspaceData = ReturnType<typeof useWorkspaceData>;
