"use client";

import { useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";

/** A place on this site to go to after signing in, or null. Anything that could lead to another site is refused. */
export function safeNextPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || /[\\\u0000-\u001f]/.test(value)) return null;
  const here = window.location.origin;
  try {
    const url = new URL(value, here);
    // "/a/..//evil.com" resolves to this origin but leaves a path that a browser would read as another host.
    if (url.origin !== here || url.pathname.startsWith("//") || url.pathname.startsWith("/auth/")) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

const never = () => () => undefined;

/**
 * One value from the address, read in the browser only so the server renders the same page for everyone. It comes from the
 * router: while a page is being opened, window.location still holds the old address.
 */
export function useQueryValue(name: string): string | null {
  const params = useSearchParams();
  return useSyncExternalStore(never, () => params.get(name), () => null);
}

export function useNextPath(): string | null {
  const params = useSearchParams();
  return useSyncExternalStore(never, () => safeNextPath(params.get("next")), () => null);
}

/** Adds the way back to a sign-in or sign-up link. */
export const withNext = (path: string, next: string | null) => (next ? `${path}?next=${encodeURIComponent(next)}` : path);
