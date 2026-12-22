"use client";

import { useCallback, useEffect, useState } from "react";
import { WorkspaceGate } from "@/components/workspace/WorkspaceGate";
import { ReportView } from "@/components/workspace/report/ReportView";
import { HistoryView } from "@/components/workspace/views/HistoryView";
import { OverviewView } from "@/components/workspace/views/OverviewView";
import { PeopleView } from "@/components/workspace/views/PeopleView";
import { ProgramsView } from "@/components/workspace/views/ProgramsView";
import { QueueView } from "@/components/workspace/views/QueueView";
import { SeverityView } from "@/components/workspace/views/SeverityView";
import { readRoute, routeHref, type WorkspaceRoute } from "./workspace-helpers";

const START: WorkspaceRoute = { view: "reports", report: null, tab: null };

export default function WorkspacePage() {
  const [route, setRoute] = useState<WorkspaceRoute>(START);

  // The address holds the view, so links, reload and the back button all work.
  useEffect(() => {
    let live = true;
    const read = () => { if (live) setRoute(readRoute(window.location.search)); };
    if (new URLSearchParams(window.location.search).get("modal") === "master-key") window.location.replace("/settings#recovery");
    queueMicrotask(read);
    window.addEventListener("popstate", read);
    return () => { live = false; window.removeEventListener("popstate", read); };
  }, []);

  const go = useCallback((href: string, replace = false) => {
    const url = new URL(href, window.location.origin);
    if (url.pathname !== "/workspace") return window.location.assign(href);
    window.history[replace ? "replaceState" : "pushState"](null, "", href);
    setRoute(readRoute(url.search));
    if (!replace) window.scrollTo?.({ top: 0 });
  }, []);
  const open = (id: string) => go(routeHref({ report: id }));

  return (
    <WorkspaceGate here={route.view} report={route.report} onGo={go}>
      {({ org, user, data }) => (
        <div key={`${org.organizationId} ${route.view} ${route.report ?? ""} ${route.focus ?? ""}`} className="u-enter">
          {route.report ? (
            <ReportView reportId={route.report} tab={route.tab} org={org} user={user} data={data} onTab={(tab) => go(routeHref({ report: route.report, tab }), true)} onBack={() => go(routeHref({}))} />
          ) : route.view === "programs" ? <ProgramsView org={org} data={data} />
            : route.view === "people" ? <PeopleView org={org} data={data} />
            : route.view === "history" ? <HistoryView orgId={org.organizationId} reports={data.reports} onOpen={open} />
            : route.view === "overview" ? <OverviewView orgId={org.organizationId} data={data} onOpen={open} onGo={go} />
            : route.view === "cvss" ? <SeverityView />
            : <QueueView data={data} focus={route.focus} onOpen={open} />}
        </div>
      )}
    </WorkspaceGate>
  );
}
