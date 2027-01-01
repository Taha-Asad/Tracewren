"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { inkInView } from "./comic/camera";

/**
 * Shared rAF scheduler for all Inked elements on the page.
 * Reads all bounding rects in one pass before writing --p, eliminating layout thrashing
 * during hydration and scrolling.
 */
const tracked = new Map<HTMLElement, string>();
let rafId = 0;
let listening = false;
let stillQuery: MediaQueryList | null = null;

function flush() {
  rafId = 0;
  if (tracked.size === 0) return;
  const still = stillQuery?.matches ?? false;
  const vh = window.innerHeight;
  // Phase 1: batch all layout reads
  const updates: Array<[HTMLElement, string]> = [];
  for (const [el, prev] of tracked) {
    const next = still ? "1" : inkInView(el.getBoundingClientRect().top, vh).toFixed(2);
    if (next !== prev) updates.push([el, next]);
  }
  // Phase 2: batch all style writes
  for (const [el, next] of updates) {
    tracked.set(el, next);
    el.style.setProperty("--p", next);
  }
}

function scheduleFlush() {
  if (!rafId) rafId = requestAnimationFrame(flush);
}

function ensureListeners() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  stillQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  window.addEventListener("scroll", scheduleFlush, { passive: true });
  window.addEventListener("resize", scheduleFlush, { passive: true });
  stillQuery.addEventListener("change", scheduleFlush);
}

function cleanupListeners() {
  if (!listening || tracked.size > 0) return;
  listening = false;
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  window.removeEventListener("scroll", scheduleFlush);
  window.removeEventListener("resize", scheduleFlush);
  stillQuery?.removeEventListener("change", scheduleFlush);
  stillQuery = null;
}

/**
 * Anything that draws or moves as it scrolls in. It sets --p (0 to 1) on its element; the styles do the rest.
 * Without scripts or with reduced motion --p is 1 and everything shows finished.
 */
export function Inked({ as: Tag = "div", className, style, id, children }: { as?: "div" | "section" | "article" | "li"; className?: string; style?: CSSProperties; id?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    ensureListeners();
    tracked.set(el, "");
    scheduleFlush();
    return () => {
      tracked.delete(el);
      cleanupListeners();
    };
  }, []);
  return <Tag ref={ref as never} className={className} style={style} id={id}>{children}</Tag>;
}
