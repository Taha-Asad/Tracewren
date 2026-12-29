"use client";

import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { Icon } from "@/components/ui/Icon";
import { routeHref } from "@/app/workspace/workspace-helpers";
import { useKeySession } from "../key-session";
import { placeName, type Place } from "./nav";
import styles from "./shell.module.css";

export interface TopBarProps {
  here: Place;
  /** The report that is open, if one is. */
  report?: string | null;
  orgName: string;
  unread: number;
  onMenu: () => void;
  onSearch: () => void;
  onBell: () => void;
  onFollow: (href: string) => (e: React.MouseEvent) => void;
}

/** Says where you are, and holds what is useful everywhere: search, the key and notifications. */
export function TopBar({ here, report, orgName, unread, onMenu, onSearch, onBell, onFollow }: TopBarProps) {
  const key = useKeySession();
  return (
    <header className={styles.topbar}>
      <button type="button" className={`u-iconbtn ${styles.menuButton}`} aria-label="Open menu" onClick={onMenu}><Icon name="menu" /></button>
      <nav aria-label="You are here" className={styles.crumbs}>
        <ol>
          <li className={styles.org}>{orgName}</li>
          {report ? <><li><a href={routeHref({})} onClick={onFollow(routeHref({}))}>Reports</a></li><li aria-current="page" className="u-mono">{report}</li></> : <li aria-current="page">{placeName(here)}</li>}
        </ol>
      </nav>
      <button type="button" className={styles.search} aria-label="Search reports, programs and people" aria-keyshortcuts="Control+K Meta+K" onClick={onSearch}><Icon name="search" size={18} /><span>Search</span><kbd>Ctrl K</kbd></button>
      <button type="button" className={styles.key} data-open={key.unlocked ? "" : undefined} aria-label={key.unlocked ? "Reports are unlocked. Lock them" : "Reports are locked. Unlock them"} onClick={key.unlocked ? key.lock : key.askToUnlock}><Icon name={key.unlocked ? "unlock" : "lock"} size={18} /><span>{key.unlocked ? "Unlocked" : "Locked"}</span></button>
      <button type="button" className={`u-iconbtn ${styles.bell}`} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} onClick={onBell}><Icon name="bell" />{unread > 0 && <i aria-hidden="true">{unread > 9 ? "9+" : unread}</i>}</button>
      <ThemeToggle />
    </header>
  );
}
