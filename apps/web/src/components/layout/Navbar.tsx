"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Drawer } from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { BRAND } from "@/lib/brand";
import { clearCachedAuthUser, getCachedAuthUser, setCachedAuthUser } from "@/lib/auth-session-cache";
import { At, Glass, Beetle, Line, Wren } from "@/components/landing/comic/ink";
import { Icon, Mark } from "@/components/ui/Icon";
import { ThemeToggle } from "./ThemeToggle";
import styles from "@/components/site/site.module.css";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

const NAV_LINKS = [
  { label: "Programs", href: "/programs" },
  { label: "Security", href: "/security" },
  { label: "Blog", href: "/blog" },
];

/** What the Learn panel holds, by who is asking. */
const LEARN = [
  { title: "You found a problem", links: [["Guide for researchers", "/learn", "Five steps, from finding to fix"], ["Write a good report", "/learn/write-a-report", "Practise on a sample"], ["Get back to a report", "/report/restore", "Open it with your recovery file"]] },
  { title: "You receive reports", links: [["Guide for teams", "/learn/teams", "From open inbox to proven fix"], ["CVSS calculator", "/cvss", "Score it with eight questions"]] },
] as const;
const LEARN_PATHS = ["/learn", "/cvss", "/guide", "/report/restore"];

interface NavbarUser {
  id: string;
  email: string;
  fullName: string | null;
}

/** The header of every public page. */
export function Navbar() {
  const [menuOpened, { toggle, close }] = useDisclosure(false);
  const [authUser, setAuthUser] = useState<NavbarUser | null>(null);
  const [inTeam, setInTeam] = useState(true);
  const [learnOpen, setLearnOpen] = useState(false);
  const bar = useRef<HTMLDivElement>(null), learnButton = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    if (!learnOpen) return;
    const away = (e: Event) => { if (!bar.current?.contains(e.target as Node)) setLearnOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setLearnOpen(false); learnButton.current?.focus(); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", key);
    };
  }, [learnOpen]);

  useIsomorphicLayoutEffect(() => {
    const cached = getCachedAuthUser();
    if (cached) setAuthUser(cached);
  }, []);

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
  const shut = () => { close(); setLearnOpen(false); };
  const here = (href: string) => (pathname === href ? "page" : undefined);
  const links = NAV_LINKS.map((link) => <Link key={link.href} href={link.href} onClick={shut} aria-current={here(link.href)} data-here={pathname?.startsWith(`${link.href}/`) || undefined}>{link.label}</Link>);
  const inLearn = LEARN_PATHS.some((p) => pathname === p || pathname?.startsWith(`${p}/`));

  return (
    <header className={styles.header} style={{ viewTransitionName: "site-header" }}>
      <a href="#content" className="u-skip">Skip to content</a>
      <div className={styles.float} ref={bar}>
        <div className={styles.bar}>
          <Link href="/" className={styles.brand} onClick={shut}>
            <Mark />
            {BRAND}
          </Link>
          <nav className={styles.nav} aria-label="Main">
            <button type="button" ref={learnButton} aria-expanded={learnOpen} aria-controls="learn-panel" data-here={inLearn || undefined} onClick={() => setLearnOpen((v) => !v)}>Learn<Icon name="down" size={16} /></button>
            {links}
          </nav>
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
        <nav id="learn-panel" className={styles.panel} aria-label="Learn" hidden={!learnOpen}>
          {LEARN.map((group) => (
            <div key={group.title}>
              <p>{group.title}</p>
              {group.links.map(([label, href, about]) => <Link key={href} href={href} onClick={shut} aria-current={here(href)}><strong>{label}</strong><span>{about}</span></Link>)}
            </div>
          ))}
          <Link href="/guide" className={styles.guideCard} onClick={shut} aria-current={here("/guide")}>
            <svg viewBox="0 0 300 130" aria-hidden="true" focusable="false"><Line d="M10 122H290" /><At x={92} y={122} s={0.22}><Wren /></At><At x={212} y={78} s={0.34} r={-50}><Beetle /></At><At x={212} y={78} s={0.44} r={-100}><Glass r={86} /></At></svg>
            <strong>The field guide</strong><span>A picture book you can page through</span>
          </Link>
        </nav>
      </div>

      <Drawer opened={menuOpened} onClose={close} position="right" size="min(420px, 100%)" title={BRAND} closeButtonProps={{ "aria-label": "Close navigation menu" }}>
        <nav className={styles.menu} aria-label="Menu">
          {links}
          {LEARN.map((group) => (
            <div key={group.title}>
              <p>{group.title}</p>
              {group.links.map(([label, href]) => <Link key={href} href={href} onClick={shut} aria-current={here(href)}>{label}</Link>)}
            </div>
          ))}
          <Link href="/guide" onClick={shut} aria-current={here("/guide")}>The field guide</Link>
          {authUser ? (
            <>
              <button type="button" onClick={handleLogout}>Sign out</button>
              <Link href={home.href} className={styles.menuCta} onClick={close}>{home.label}</Link>
            </>
          ) : (
            <>
              <Link href="/auth/login" onClick={close}>Sign in</Link>
              <Link href="/workspace/new" className={styles.menuCta} onClick={close}>Start a program</Link>
            </>
          )}
        </nav>
      </Drawer>
    </header>
  );
}
