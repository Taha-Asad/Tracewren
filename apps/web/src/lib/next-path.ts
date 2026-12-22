"use client";

import { useSyncExternalStore } from "react";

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

/** One value from the address, read in the browser only so the server renders the same page for everyone. */
export function useQueryValue(name: string): string | null {
  return useSyncExternalStore(never, () => new URLSearchParams(window.location.search).get(name), () => null);
}

export function useNextPath(): string | null {
  return useSyncExternalStore(never, () => safeNextPath(new URLSearchParams(window.location.search).get("next")), () => null);
}

/** Adds the way back to a sign-in or sign-up link. */
export const withNext = (path: string, next: string | null) => (next ? `${path}?next=${encodeURIComponent(next)}` : path);
