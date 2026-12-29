"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Drawer } from "@mantine/core";
import { routeHref } from "@/app/workspace/workspace-helpers";
import { InboxDrawer } from "@/components/inbox/InboxDrawer";
import { useInbox } from "@/lib/use-inbox";
import { useKeySession } from "../key-session";
import { splitQueue } from "../queue";
import type { Membership, UserProfile } from "../types";
import type { WorkspaceData } from "../use-workspace";
import { deadlinesFor } from "./deadlines";
import type { Place } from "./nav";
import { SearchPalette } from "./SearchPalette";
import { SetupNotice } from "./SetupNotice";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { UnlockDialog } from "./UnlockDialog";
import styles from "./shell.module.css";

export interface WorkspaceShellProps {
  here: Place;
  report?: string | null;
  user: UserProfile;
  memberships: Membership[];
  org: Membership;
  data: WorkspaceData;
  onSwitch: (organizationId: string) => void;
  onNewWorkspace: () => void;
  onSignOut: () => void;
  /** Moves inside the workspace without a page load; anything else is a normal link. */
  onGo: (href: string) => void;
  children: ReactNode;
}

export function WorkspaceShell({ here, report, user, memberships, org, data, onSwitch, onNewWorkspace, onSignOut, onGo, children }: WorkspaceShellProps) {
  const key = useKeySession();
  const [menu, setMenu] = useState(false);
  const [search, setSearch] = useState(false);
  const [bell, setBell] = useState(false);
  const inbox = useInbox(org.organizationId);
  const deadlines = useMemo(() => deadlinesFor(data.reports), [data.reports]);
  const waiting = useMemo(() => splitQueue(data.reports).team.length, [data.reports]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearch(true); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const follow = (href: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    setMenu(false);
    onGo(href);
  };
  const side = (
    <Sidebar
      here={here} user={user} org={org} memberships={memberships} waiting={waiting} onSignOut={onSignOut} onFollow={follow}
      onSwitch={(id) => { setMenu(false); key.lock(); onSwitch(id); }} onNewWorkspace={() => { setMenu(false); onNewWorkspace(); }}
    />
  );

  return (
    <div className={styles.page}>
      <a href="#content" className="u-skip">Skip to content</a>
      <aside className={styles.column} aria-label="Sidebar">{side}</aside>
      <div className={styles.body}>
        <TopBar here={here} report={report} orgName={org.organizationName} unread={inbox.unread} onMenu={() => setMenu(true)} onSearch={() => setSearch(true)} onBell={() => setBell(true)} onFollow={follow} />
        <main id="content" tabIndex={-1} className={styles.main}><SetupNotice org={org} inSettings={here === "settings"} onFollow={follow} />{children}</main>
      </div>

      <Drawer opened={menu} onClose={() => setMenu(false)} position="left" size={300} withCloseButton={false} padding={0} attributes={{ content: { "aria-label": "Menu" } }} classNames={{ body: styles.drawerBody }}>{menu && side}</Drawer>
      <SearchPalette opened={search} onClose={() => setSearch(false)} data={data} onGo={onGo} />
      <InboxDrawer opened={bell} onClose={() => setBell(false)} inbox={inbox} deadlines={deadlines} onOpenReport={(id) => onGo(routeHref({ report: id }))} />
      <UnlockDialog userId={user.id} />
    </div>
  );
}
