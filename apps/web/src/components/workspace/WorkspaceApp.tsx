"use client";

import { useCallback, useEffect, useState, type MouseEvent } from "react";
import { SettingsView } from "@/components/settings/SettingsView";
import { readRoute, routeHref, type WorkspaceRoute } from "@/app/workspace/workspace-helpers";
import { WorkspaceGate } from "./WorkspaceGate";
import { ReportView } from "./report/ReportView";
import { HistoryView } from "./views/HistoryView";
import { OverviewView } from "./views/OverviewView";
import { PeopleView } from "./views/PeopleView";
import { ProgramsView } from "./views/ProgramsView";
import { QueueView } from "./views/QueueView";
import { SeverityView } from "./views/SeverityView";

interface Spot { settings: boolean; hash: string; route: WorkspaceRoute }
const OURS = ["/workspace", "/settings"];

/** Links older than the redesign point at places that have moved. */
function movedTo(url: URL): string | null {
  if (url.pathname === "/workspace" && url.searchParams.get("modal") === "master-key") return "/settings#recovery";
  return url.pathname === "/settings" && url.hash === "#members" ? "/workspace?view=people" : null;
}

/**
 * The signed-in app. /workspace and /settings both show it, so going from one to the other changes only the middle of the
 * page: the lists stay loaded and an opened key stays open, until it is idle, locked, or the page is closed.
 */
export function WorkspaceApp({ settings = false }: { settings?: boolean }) {
  const [spot, setSpot] = useState<Spot>({ settings, hash: "", route: { view: "reports", report: null, tab: null } });

  const go = useCallback((href: string, replace = false) => {
    let url = new URL(href, window.location.href);
    if (url.origin !== window.location.origin || !OURS.includes(url.pathname)) return window.location.assign(href);
    const moved = movedTo(url);
    if (moved) url = new URL(moved, url);
    window.history[replace ? "replaceState" : "pushState"](null, "", url.pathname + url.search + url.hash);
    setSpot({ settings: url.pathname === "/settings", hash: url.hash, route: readRoute(url.search) });
    if (!replace) window.scrollTo?.({ top: 0, behavior: "instant" });
  }, []);

  // The address holds the place, so links, reload and the back button all work.
  useEffect(() => {
    let live = true;
    const read = () => { if (live && OURS.includes(window.location.pathname)) go(window.location.href, true); };
    // The browser's own back and forward: only read the address, never write to that entry.
    const back = () => {
      const url = new URL(window.location.href);
      if (live && OURS.includes(url.pathname)) setSpot({ settings: url.pathname === "/settings", hash: url.hash, route: readRoute(url.search) });
    };
    const first = new URL(window.location.href);
    queueMicrotask(movedTo(first) ? read : back);
    window.addEventListener("popstate", back);
    window.addEventListener("hashchange", back);
    return () => { live = false; window.removeEventListener("popstate", back); window.removeEventListener("hashchange", back); };
  }, [go]);

  /** Links in the page itself. Ones that handle their own click, inside the workspace, are left to do so. */
  const follow = (early: boolean) => (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element).closest?.("a");
    if (!link || link.target || link.hasAttribute("download")) return;
    const url = new URL(link.href, window.location.href);
    if (url.origin !== window.location.origin || !OURS.includes(url.pathname)) return;
    if (early && !spot.settings && url.pathname !== "/settings") return;
    e.preventDefault();
    go(url.href);
  };

  const { route } = spot;
  const open = (id: string) => go(routeHref({ report: id }));
  return (
    <WorkspaceGate here={spot.settings ? "settings" : route.view} report={spot.settings ? null : route.report} onGo={go} alone={spot.settings ? (user, onMfa) => <div onClickCapture={follow(true)}><SettingsView org={null} user={user} hash={spot.hash} onMfa={onMfa} /></div> : undefined}>
      {({ org, user, data, onMfa }) => (
        <div key={spot.settings ? "settings" : `${route.view} ${route.report ?? ""} ${route.focus ?? ""}`} className="u-enter" onClickCapture={follow(true)} onClick={follow(false)}>
          {spot.settings ? <SettingsView org={org} user={user} hash={spot.hash} onMfa={onMfa} /> : route.report ? (
            <ReportView reportId={route.report} tab={route.tab} org={org} user={user} data={data} onTab={(tab) => go(routeHref({ report: route.report, tab }), true)} onBack={() => go(routeHref({}))} />
          ) : route.view === "programs" ? <ProgramsView org={org} data={data} />
            : route.view === "people" ? <PeopleView org={org} data={data} />
            : route.view === "history" ? <HistoryView orgId={org.organizationId} reports={data.reports} onOpen={open} />
            : route.view === "overview" ? <OverviewView orgId={org.organizationId} data={data} onOpen={open} onGo={go} />
            : route.view === "cvss" ? <SeverityView />
            : <QueueView data={data} focus={route.focus} onOpen={open} />}        </div>
      )}
    </WorkspaceGate>
  );
}
