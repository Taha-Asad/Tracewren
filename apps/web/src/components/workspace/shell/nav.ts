import { routeHref, type WorkspaceView } from "@/app/workspace/workspace-helpers";
import type { IconName } from "@/components/ui/Icon";

export type Place = WorkspaceView | "settings";
export interface NavItem { id: Place; label: string; icon: IconName; href: string }

/** Only places that exist. Discussions and fixes live inside a report, so they are not listed here. */
export const NAV: Array<{ title: string; items: NavItem[] }> = [
  { title: "Work", items: [
    { id: "overview", label: "Overview", icon: "overview", href: routeHref({ view: "overview" }) },
    { id: "reports", label: "Reports", icon: "reports", href: routeHref({ view: "reports" }) },
    { id: "programs", label: "Programs", icon: "scope", href: routeHref({ view: "programs" }) },
  ] },
  { title: "Reference", items: [
    { id: "history", label: "Audit history", icon: "history", href: routeHref({ view: "history" }) },
    { id: "cvss", label: "CVSS calculator", icon: "gauge", href: routeHref({ view: "cvss" }) },
  ] },
  { title: "Workspace", items: [
    { id: "people", label: "Team", icon: "people", href: routeHref({ view: "people" }) },
    { id: "settings", label: "Settings", icon: "settings", href: "/settings" },
  ] },
];

export const placeName = (id: Place) => NAV.flatMap((g) => g.items).find((n) => n.id === id)?.label ?? "Workspace";
