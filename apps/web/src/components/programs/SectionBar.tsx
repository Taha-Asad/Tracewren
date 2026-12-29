"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./page.module.css";

/** The parts of the page in one bar that stays in view. It marks the part being read. */
export function SectionBar({ parts, side }: { /** On wide screens it stands beside the text as a list of contents. */ side?: boolean; parts: Array<{ id: string; label: string; /** The part stands beside the others on wide screens, so only phones need the link. */ narrow?: boolean }> }) {
  const bar = useRef<HTMLElement>(null);
  const [here, setHere] = useState(parts[0]?.id);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    let frame = 0;
    const look = () => {
      frame = 0;
      const nav = bar.current;
      if (!nav) return;
      const box = nav.getBoundingClientRect();
      setStuck(box.top <= parseFloat(getComputedStyle(nav).top) + 0.5);
      const seen = [...nav.querySelectorAll<HTMLAnchorElement>("a")].filter((a) => a.offsetParent).map((a) => a.hash.slice(1));
      const end = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      const passed = seen.filter((id) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) <= Math.min(box.bottom, box.top + 60) + 80);
      setHere(end ? seen[seen.length - 1] : passed[passed.length - 1] ?? seen[0]);
    };
    const soon = () => { frame ||= requestAnimationFrame(look); };
    soon();
    window.addEventListener("scroll", soon, { passive: true });
    window.addEventListener("resize", soon);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", soon); window.removeEventListener("resize", soon); };
  }, []);

  // On phones the bar scrolls sideways: keep the marked part in view without moving the page.
  useEffect(() => {
    const row = bar.current?.firstElementChild, a = row?.querySelector<HTMLElement>("[aria-current]");
    if (row && a) row.scrollLeft = a.offsetLeft - (row.clientWidth - a.offsetWidth) / 2;
  }, [here]);

  return (
    <nav ref={bar} className={styles.bar} data-side={side ? "" : undefined} data-stuck={stuck ? "" : undefined} aria-label="On this page">
      <div className="u-wrap">{parts.map((p) => <a key={p.id} href={`#${p.id}`} data-narrow={p.narrow ? "" : undefined} aria-current={p.id === here ? "location" : undefined}>{p.label}</a>)}</div>
    </nav>
  );
}
