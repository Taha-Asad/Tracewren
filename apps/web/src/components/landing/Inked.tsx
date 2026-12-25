"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { inkInView } from "./comic/camera";

/**
 * Anything that draws or moves as it scrolls in. It sets --p (0 to 1) on its element; the styles do the rest.
 * Without scripts or with reduced motion --p is 1 and everything shows finished.
 */
export function Inked({ as: Tag = "div", className, style, id, children }: { as?: "div" | "section" | "article" | "li"; className?: string; style?: CSSProperties; id?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!el) return;
    let frame = 0, last = "";
    const draw = () => {
      frame = 0;
      const p = still.matches ? "1" : inkInView(el.getBoundingClientRect().top, window.innerHeight).toFixed(2);
      if (p !== last) el.style.setProperty("--p", (last = p));
    };
    const ask = () => { frame ||= requestAnimationFrame(draw); };
    draw();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    still.addEventListener("change", ask);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
      still.removeEventListener("change", ask);
    };
  }, []);
  return <Tag ref={ref as never} className={className} style={style} id={id}>{children}</Tag>;
}
