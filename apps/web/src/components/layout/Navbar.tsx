"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Drawer } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { BRAND } from "@/lib/brand";
import { clearCachedAuthUser, getCachedAuthUser, setCachedAuthUser } from "@/lib/auth-session-cache";
import { Icon, Mark } from "@/components/ui/Icon";
import { ThemeToggle } from "./ThemeToggle";
import styles from "@/components/site/site.module.css";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const NAV_LINKS = [
  { label: "Learn", href: "/learn" },
  { label: "Programs", href: "/programs" },
  { label: "Security", href: "/#security" },
  { label: "Severity calculator", href: "/cvss" },
];

interface NavbarUser {
  id: string;
  email: string;
  fullName: string | null;
}

/** On the landing page the header starts open and folds into the capsule once the page moves; elsewhere it is always the capsule. */
export function Navbar({ open = false }: { open?: boolean }) {
  const [menuOpened, { toggle, close }] = useDisclosure(false);
  const [authUser, setAuthUser] = useState<NavbarUser | null>(null);
  const [inTeam, setInTeam] = useState(true);
  const [moved, setMoved] = useState(false);
  const pathname = usePathname();

  useIsomorphicLayoutEffect(() => {
    const cached = getCachedAuthUser();
    if (cached) setAuthUser(cached);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onScroll = () => setMoved(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [open]);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { credentials: "include", cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        if (data?.user) {
          setAuthUser(data.user);
          setCachedAuthUser(data.user);
          setInTeam(!Array.isArray(data.memberships) || data.memberships.length > 0);
        } else {
          setAuthUser(null);
          clearCachedAuthUser();
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  const handleLogout = async () => {
    clearCachedAuthUser();
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "include" });
    } catch {
      // The session may already be gone; the redirect below shows the signed-out page either way.
    }
    setAuthUser(null);
    close();
    window.location.href = "/";
  };

  /** Researchers without a workspace go to the reports they sent. */
  const home = inTeam ? { href: "/workspace", label: "Open workspace" } : { href: "/hunter/reports", label: "Your reports" };
  const links = NAV_LINKS.map((link) => (
    <Link key={link.href} href={link.href} onClick={close} aria-current={pathname === link.href ? "page" : undefined}>
      {link.label}
    </Link>
  ));

  return (
    <header className={styles.header}>
      <div className="u-wrap">
        <div className={styles.bar} data-solid={!open || moved ? "" : undefined}>
          <Link href="/" className={styles.brand}>
            <Mark />
            {BRAND}
          </Link>
          <nav className={styles.nav} aria-label="Main">{links}</nav>
          <div className={styles.side}>
            <ThemeToggle />
            {authUser ? (
              <>
                <button type="button" className={styles.wideOnly} onClick={handleLogout}>Sign out</button>
                <Link href={home.href} className={`${styles.cta} ${styles.wideOnly}`}>{home.label}</Link>
              </>
            ) : (
              <>
                <Link href="/auth/login" className={styles.wideOnly}>Sign in</Link>
                <Link href="/workspace/new" className={`${styles.cta} ${styles.wideOnly}`}>Start a program</Link>
              </>
            )}
            <button type="button" className={styles.menuButton} aria-label="Open navigation menu" aria-expanded={menuOpened} onClick={toggle}>
              <Icon name="menu" />
            </button>
          </div>
        </div>
      </div>

      <Drawer opened={menuOpened} onClose={close} position="right" size="min(420px, 100%)" title={BRAND} closeButtonProps={{ "aria-label": "Close navigation menu" }}>
        <nav className={styles.menu} aria-label="Menu">
          {links}
          {authUser ? (
            <>
              <button type="button" onClick={handleLogout}>Sign out</button>
              <Link href={home.href} className={styles.menuCta} onClick={close}>{home.label}</Link>
            </>
          ) : (
            <>
              <Link href="/report/restore" onClick={close}>Get back to a report</Link>
              <Link href="/auth/login" onClick={close}>Sign in</Link>
              <Link href="/workspace/new" className={styles.menuCta} onClick={close}>Start a program</Link>
            </>
          )}
        </nav>
      </Drawer>
    </header>
  );
}
