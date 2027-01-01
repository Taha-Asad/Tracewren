"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Drawer } from "@mantine/core";
import { BRAND } from "@/lib/brand";
import styles from "@/components/site/site.module.css";

interface NavbarDrawerProps {
  opened: boolean;
  onClose: () => void;
  links: ReactNode;
  learn: ReadonlyArray<{ readonly title: string; readonly links: ReadonlyArray<readonly [string, string, string]> }>;
  authUser: { id: string; email: string; fullName: string | null } | null;
  home: { href: string; label: string };
  here: (href: string) => "page" | undefined;
  shut: () => void;
  handleLogout: () => Promise<void>;
}

export function NavbarDrawer({ opened, onClose, links, learn, authUser, home, here, shut, handleLogout }: NavbarDrawerProps) {
  return (
    <Drawer opened={opened} onClose={onClose} position="right" size="min(420px, 100%)" title={BRAND} closeButtonProps={{ "aria-label": "Close navigation menu" }}>
      <nav className={styles.menu} aria-label="Menu">
        {links}
        {learn.map((group) => (
          <div key={group.title}>
            <p>{group.title}</p>
            {group.links.map(([label, href]) => <Link key={href} href={href} onClick={shut} aria-current={here(href)}>{label}</Link>)}
          </div>
        ))}
        <Link href="/guide" onClick={shut} aria-current={here("/guide")}>The field guide</Link>
        {authUser ? (
          <>
            <button type="button" onClick={handleLogout}>Sign out</button>
            <Link href={home.href} className={styles.menuCta} onClick={onClose}>{home.label}</Link>
          </>
        ) : (
          <>
            <Link href="/auth/login" onClick={onClose}>Sign in</Link>
            <Link href="/workspace/new" className={styles.menuCta} onClick={onClose}>Start a program</Link>
          </>
        )}
      </nav>
    </Drawer>
  );
}
