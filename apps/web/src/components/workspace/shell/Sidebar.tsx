"use client";

import { useState } from "react";
import { Popover } from "@mantine/core";
import Link from "next/link";
import { Icon, Mark } from "@/components/ui/Icon";
import { BRAND } from "@/lib/brand";
import { formatRole, type Membership, type UserProfile } from "../types";
import { NAV, type Place } from "./nav";
import styles from "./shell.module.css";

export interface SidebarProps {
  here: Place;
  user: UserProfile;
  org: Membership;
  memberships: Membership[];
  /** Reports that wait for the team, shown beside Reports. */
  waiting: number;
  onSwitch: (organizationId: string) => void;
  onNewWorkspace: () => void;
  onSignOut: () => void;
  onFollow: (href: string) => (e: React.MouseEvent) => void;
}

function Switcher({ org, memberships, onSwitch, onNewWorkspace }: Pick<SidebarProps, "org" | "memberships" | "onSwitch" | "onNewWorkspace">) {
  const [open, setOpen] = useState(false);
  return (
    <Popover opened={open} onChange={setOpen} position="bottom-start" width={280} trapFocus returnFocus>
      <Popover.Target>
        <button type="button" className={styles.switch} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}><span>{org.organizationName}</span><Icon name="sort" size={18} /></button>
      </Popover.Target>
      <Popover.Dropdown aria-label="Switch workspace">
        <div className={styles.pop}>
          {memberships.map((m) => {
            const current = m.organizationId === org.organizationId;
            return (
              <button key={m.organizationId} type="button" aria-current={current ? "true" : undefined} onClick={() => { setOpen(false); if (!current) onSwitch(m.organizationId); }}>
                <span>{m.organizationName}<small>{formatRole(m.role)}</small></span>{current && <Icon name="check" size={18} />}
              </button>
            );
          })}
          <hr />
          <button type="button" onClick={() => { setOpen(false); onNewWorkspace(); }}><Icon name="plus" size={18} />New workspace</button>
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}

function Account({ user, org, onSignOut, onFollow }: Pick<SidebarProps, "user" | "org" | "onSignOut" | "onFollow">) {
  const [open, setOpen] = useState(false);
  const name = user.fullName || user.email;
  return (
    <Popover opened={open} onChange={setOpen} position="top-start" width={280} trapFocus returnFocus>
      <Popover.Target>
        <button type="button" className={styles.account} aria-label={`Your account, ${name}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span className={styles.face} aria-hidden="true">{name.charAt(0).toUpperCase()}</span><span>{name}<small>{formatRole(org.role)}</small></span>
        </button>
      </Popover.Target>
      <Popover.Dropdown>
        <div className={styles.pop}>
          <p className="u-sm u-soft u-break">Signed in as {user.email}</p>
          <hr />
          <a href="/settings#keys" onClick={(e) => { setOpen(false); onFollow("/settings#keys")(e); }}><Icon name="key" size={18} />Your keys</a>
          <Link href="/hunter/reports"><Icon name="file" size={18} />Reports you sent</Link>
          <button type="button" onClick={onSignOut}><Icon name="back" size={18} />Sign out</button>
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}

/** Workspace, sections, person. The same content is the desktop column and the phone drawer. */
export function Sidebar({ here, user, org, memberships, waiting, onSwitch, onNewWorkspace, onSignOut, onFollow }: SidebarProps) {
  return (
    <div className={`on-deep ${styles.sidebar}`}>
      <Link href="/" className={styles.brand}><Mark size={32} />{BRAND}</Link>
      <Switcher org={org} memberships={memberships} onSwitch={onSwitch} onNewWorkspace={onNewWorkspace} />
      <nav className={styles.nav} aria-label="Workspace">
        {NAV.map((group) => (
          <div key={group.title} role="group" aria-label={group.title}>
            <p aria-hidden="true">{group.title}</p>
            {group.items.map((n) => (
              <a key={n.id} href={n.href} aria-current={n.id === here ? "page" : undefined} onClick={onFollow(n.href)}>
                <Icon name={n.icon} size={18} />{n.label}
                {n.id === "reports" && waiting > 0 && <span className={styles.count}>{waiting}<span className="u-sr"> waiting for your team</span></span>}
              </a>
            ))}
          </div>
        ))}
      </nav>
      <Account user={user} org={org} onSignOut={onSignOut} onFollow={onFollow} />
    </div>
  );
}
