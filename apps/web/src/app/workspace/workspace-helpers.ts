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

export type WorkspaceView = "reports" | "programs" | "people" | "history";
export interface WorkspaceRoute { view: WorkspaceView; report: string | null; tab: string | null }

/** Links sent before the redesign (Slack messages, bookmarks) keep working. */
const OLD_VIEWS: Record<string, WorkspaceView> = { dashboard: "reports", report: "reports", discussions: "reports", workspaces: "reports", "triage-members": "people" };
const VIEWS: readonly string[] = ["reports", "programs", "people", "history"];

export function readRoute(search: string): WorkspaceRoute {
  const p = new URLSearchParams(search);
  const view = p.get("view") ?? "";
  const report = p.get("report");
  return { view: report ? "reports" : VIEWS.includes(view) ? (view as WorkspaceView) : OLD_VIEWS[view] ?? "reports", report, tab: report ? p.get("tab") : null };
}

export function routeHref(route: Partial<WorkspaceRoute>): string {
  const p = new URLSearchParams();
  if (route.report) p.set("report", route.report);
  else if (route.view && route.view !== "reports") p.set("view", route.view);
  if (route.report && route.tab) p.set("tab", route.tab);
  return p.size ? `/workspace?${p}` : "/workspace";
}
