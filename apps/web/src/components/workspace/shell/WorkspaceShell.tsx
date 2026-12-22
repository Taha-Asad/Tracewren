"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Drawer, Popover } from "@mantine/core";
import Link from "next/link";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Icon, Mark } from "@/components/ui/Icon";
import { BRAND } from "@/lib/brand";
import { routeHref, type WorkspaceView } from "@/app/workspace/workspace-helpers";
import { useKeySession } from "../key-session";
import { formatRole, type Membership, type UserProfile } from "../types";
import type { WorkspaceData } from "../use-workspace";
import { NoticesDrawer } from "./NoticesDrawer";
import { loadMarks, noticesFor, saveMarks, type NoticeMarks } from "./notices";
import { SearchPalette } from "./SearchPalette";
import { UnlockDialog } from "./UnlockDialog";
import styles from "./shell.module.css";

const NAV: Array<{ id: WorkspaceView | "settings"; label: string; href: string }> = [
  { id: "reports", label: "Reports", href: routeHref({ view: "reports" }) },
  { id: "programs", label: "Programs", href: routeHref({ view: "programs" }) },
  { id: "people", label: "People", href: routeHref({ view: "people" }) },
  { id: "history", label: "History", href: routeHref({ view: "history" }) },
  { id: "settings", label: "Settings", href: "/settings" },
];

export interface WorkspaceShellProps {
  here: WorkspaceView | "settings";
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

function Switcher({ org, memberships, onSwitch, onNewWorkspace }: Pick<WorkspaceShellProps, "org" | "memberships" | "onSwitch" | "onNewWorkspace">) {
  const [open, setOpen] = useState(false);
  return (
    <Popover opened={open} onChange={setOpen} position="bottom-start" radius={14} shadow="md" trapFocus returnFocus>
      <Popover.Target><button type="button" className={styles.switch} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}><span>{org.organizationName}</span><Icon name="down" size={18} /></button></Popover.Target>
      <Popover.Dropdown p={8} aria-label="Switch workspace">
        <div className={styles.pop}>
          {memberships.map((m) => (
            <button key={m.organizationId} type="button" aria-current={m.organizationId === org.organizationId ? "true" : undefined} onClick={() => { setOpen(false); if (m.organizationId !== org.organizationId) onSwitch(m.organizationId); }}>
              <span className={styles.initial}>{m.organizationName.charAt(0).toUpperCase()}</span><span>{m.organizationName}<small>{formatRole(m.role)}</small></span>{m.organizationId === org.organizationId && <Icon name="check" />}
            </button>
          ))}
          <hr />
          <button type="button" onClick={() => { setOpen(false); onNewWorkspace(); }}><span className={styles.initial}><Icon name="plus" size={18} /></span>New workspace</button>
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}

export function WorkspaceShell({ here, user, memberships, org, data, onSwitch, onNewWorkspace, onSignOut, onGo, children }: WorkspaceShellProps) {
  const key = useKeySession();
  const [menu, setMenu] = useState(false);
  const [account, setAccount] = useState(false);
  const [search, setSearch] = useState(false);
  const [bell, setBell] = useState(false);
  const owner = `${org.organizationId} ${user.id}`;
  const [kept, setKept] = useState<{ owner: string; marks: NoticeMarks }>({ owner: "", marks: {} });

  useEffect(() => {
    let live = true;
    queueMicrotask(() => { if (live) setKept({ owner, marks: loadMarks(org.organizationId, user.id) }); });
    return () => { live = false; };
  }, [owner, org.organizationId, user.id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearch(true); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const marks = useMemo(() => (kept.owner === owner ? kept.marks : {}), [kept, owner]);
  const notices = useMemo(() => noticesFor(data.reports), [data.reports]);
  const unread = notices.filter((n) => !marks[n.id]).length;
  const go = (href: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    setMenu(false);
    onGo(href);
  };
  const links = NAV.map((n) => <a key={n.id} href={n.href} aria-current={n.id === here ? "page" : undefined} onClick={go(n.href)}>{n.label}</a>);
  const name = user.fullName || user.email;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className="u-wrap">
          <div className={`on-deep ${styles.bar}`}>
            <Link href="/" className={`${styles.mark} ${styles.wide}`} aria-label={`${BRAND} home`}><Mark size={26} /></Link>
            <Switcher org={org} memberships={memberships} onSwitch={(id) => { key.lock(); onSwitch(id); }} onNewWorkspace={onNewWorkspace} />
            <nav className={styles.nav} aria-label="Workspace">{links}</nav>
            <div className={styles.tools}>
              <button type="button" className={styles.key} aria-label={key.unlocked ? "Reports are unlocked. Lock them" : "Reports are locked. Unlock them"} onClick={key.unlocked ? key.lock : key.askToUnlock}><Icon name={key.unlocked ? "unlock" : "lock"} size={18} /><span>{key.unlocked ? "Unlocked" : "Locked"}</span></button>
              <button type="button" className="u-iconbtn" aria-label="Search" onClick={() => setSearch(true)}><Icon name="search" /></button>
              <button type="button" className={`u-iconbtn ${styles.bell}`} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} onClick={() => setBell(true)}><Icon name="bell" />{unread > 0 && <i aria-hidden="true">{unread > 9 ? "9+" : unread}</i>}</button>
              <Popover opened={account} onChange={setAccount} position="bottom-end" radius={14} shadow="md" trapFocus returnFocus>
                <Popover.Target><button type="button" className={`u-iconbtn ${styles.wide}`} aria-label="Your account" aria-expanded={account} onClick={() => setAccount((o) => !o)}><span className={styles.avatar}>{name.charAt(0).toUpperCase()}</span></button></Popover.Target>
                <Popover.Dropdown p={8}><div className={styles.pop}><p style={{ padding: "8px 12px" }}><strong>{name}</strong><br /><span className="u-sm u-soft u-break">{user.email}</span></p><hr /><a href="/settings#keys" onClick={(e) => { setAccount(false); go("/settings#keys")(e); }}><Icon name="key" />Your keys</a><Link href="/hunter/reports"><Icon name="file" />Reports you sent</Link><button type="button" onClick={onSignOut}><Icon name="back" />Sign out</button></div></Popover.Dropdown>
              </Popover>
              <span className={styles.wide}><ThemeToggle /></span>
              <button type="button" className={`u-iconbtn ${styles.menuButton}`} aria-label="Open menu" onClick={() => setMenu(true)}><Icon name="menu" /></button>
            </div>
          </div>
        </div>
      </header>
      <main className={`u-wrap ${styles.main}`}>{children}</main>

      <Drawer opened={menu} onClose={() => setMenu(false)} position="right" size="xs" title={org.organizationName}>
        <nav className={styles.menu} aria-label="Menu">{links}<Link href="/hunter/reports">Reports you sent</Link><button type="button" onClick={onSignOut}>Sign out</button><div style={{ paddingTop: 12 }}><ThemeToggle /></div></nav>
      </Drawer>
      <SearchPalette opened={search} onClose={() => setSearch(false)} data={data} onGo={onGo} />
      <NoticesDrawer opened={bell} onClose={() => setBell(false)} notices={notices} marks={marks} onMarks={(next) => { setKept({ owner, marks: next }); saveMarks(org.organizationId, user.id, next, notices); }} onOpenReport={(id) => onGo(routeHref({ report: id }))} />
      <UnlockDialog userId={user.id} />
    </div>
  );
}
