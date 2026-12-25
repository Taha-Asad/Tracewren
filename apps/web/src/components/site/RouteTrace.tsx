"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

/** Quick pages never show it; a page that never comes does not leave it running. */
const SHOW_AFTER_MS = 180, GIVE_UP_MS = 12_000;

/** A line across the top of the window from the click on a link until the next page is there. */
export function RouteTrace() {
  const path = usePathname();
  const [from, setFrom] = useState<string | null>(null);

  useEffect(() => {
    let show = 0, stop = 0;
    const clear = () => { window.clearTimeout(show); window.clearTimeout(stop); };
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest("a") : null;
      if (!link?.href || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
      const url = new URL(link.href);
      if (url.origin !== window.location.origin || url.pathname === path || url.pathname.startsWith("/api/")) return;
      clear();
      show = window.setTimeout(() => setFrom(path), SHOW_AFTER_MS);
      stop = window.setTimeout(() => setFrom(null), GIVE_UP_MS);
    };
    document.addEventListener("click", onClick);
    return () => { clear(); document.removeEventListener("click", onClick); };
  }, [path]);

  // Tied to the page it started on, so arriving anywhere else ends it.
  return from !== null && from === path ? <div className="u-route" aria-hidden="true"><i /></div> : null;
}
