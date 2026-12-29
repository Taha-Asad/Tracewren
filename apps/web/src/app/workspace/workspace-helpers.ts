import type { Membership } from "@/components/workspace/types";

export function generateSlugFromName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function resolveInitialOrgId(
  serverMemberships: Membership[],
  userId?: string,
  search?: string,
): string | null {
  if (serverMemberships.length === 0) return null;
  const urlParams = search ? new URLSearchParams(search) : null;
  const paramOrg = urlParams?.get("orgId") || urlParams?.get("org");
  const paramSlug = urlParams?.get("orgSlug");
  const savedOrgId =
    typeof window !== "undefined" && userId
      ? localStorage.getItem(`bbt_active_org_${userId}`)
      : null;

  const matched =
    (paramOrg && serverMemberships.find((m) => m.organizationId === paramOrg)) ||
    (paramSlug && serverMemberships.find((m) => m.organizationSlug === paramSlug)) ||
    (savedOrgId && serverMemberships.find((m) => m.organizationId === savedOrgId));

  return matched ? matched.organizationId : serverMemberships[0].organizationId;
}

export type WorkspaceView = "overview" | "reports" | "programs" | "people" | "history" | "cvss";
/** What a figure on the overview opens the queue with. */
export type QueueFocus = "severe" | "triage" | "retest" | "late";
export interface WorkspaceRoute { view: WorkspaceView; report: string | null; tab: string | null; focus?: QueueFocus }

/** Links sent before the redesign (Slack messages, bookmarks) keep working. */
const OLD_VIEWS: Record<string, WorkspaceView> = { dashboard: "reports", "cvss-calculator": "cvss", report: "reports", discussions: "reports", workspaces: "reports", "triage-members": "people" };
const VIEWS: readonly string[] = ["overview", "reports", "programs", "people", "history", "cvss"];
const FOCUS: readonly string[] = ["severe", "triage", "retest", "late"];

export function readRoute(search: string): WorkspaceRoute {
  const p = new URLSearchParams(search);
  const view = p.get("view") ?? "";
  const report = p.get("report");
  const focus = p.get("focus") ?? "";
  return { view: report ? "reports" : VIEWS.includes(view) ? (view as WorkspaceView) : OLD_VIEWS[view] ?? "reports", report, tab: report ? p.get("tab") : null, focus: !report && FOCUS.includes(focus) ? (focus as QueueFocus) : undefined };
}

export function routeHref(route: Partial<WorkspaceRoute>): string {
  const p = new URLSearchParams();
  if (route.report) p.set("report", route.report);
  else if (route.view && route.view !== "reports") p.set("view", route.view);
  if (route.report && route.tab) p.set("tab", route.tab);
  if (!route.report && route.focus) p.set("focus", route.focus);
  return p.size ? `/workspace?${p}` : "/workspace";
}
