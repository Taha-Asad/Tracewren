"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { frameShot, inkAt, inkInView, shotAt, type Box } from "./camera";
import styles from "./comic.module.css";
import { PANELS } from "./panels";

/** Must match the media query in comic.module.css that turns the page of panels into a stage. */
const STAGE = "(min-width: 1024px) and (min-height: 620px) and (prefers-reduced-motion: no-preference)";
const LAST = PANELS.length;
const HEADER = 65, RAIL = 76;

/**
 * One report as a page of six panels. On a large screen the page is pinned and scrolling moves a camera
 * from panel to panel, then back to show the whole page. Elsewhere the panels stack and draw as they
 * scroll in. Without scripts, or with reduced motion, everything is simply there.
 */
export function ComicStrip() {
  const root = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLOListElement>(null);
  const [step, setStep] = useState(0);

  useEffect(() => {
    const section = root.current, page = sheet.current;
    if (!section || !page) return;
    const stage = window.matchMedia(STAGE), still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const panels = Array.from(page.children) as HTMLElement[];
    let frame = 0;

    const draw = () => {
      frame = 0;
      if (still.matches) {
        page.style.transform = "";
        panels.forEach((p) => p.style.removeProperty("--p"));
        return;
      }
      const vh = window.innerHeight, top = section.getBoundingClientRect().top;
      if (!stage.matches) {
        page.style.transform = "";
        panels.forEach((p) => p.style.setProperty("--p", inkInView(p.getBoundingClientRect().top, vh).toFixed(3)));
        return;
      }
      const vw = document.documentElement.clientWidth, track = section.offsetHeight - vh;
      const t = top > 0 ? -top / vh : Math.min(1, -top / track) * LAST;
      const view: Box = { x: 40, y: HEADER + 16, w: vw - 80, h: vh - HEADER - RAIL - 24 };
      const boxes = panels.map((p) => ({ x: p.offsetLeft, y: p.offsetTop, w: p.offsetWidth, h: p.offsetHeight }));
      // The last shot leaves the left third free for the closing words.
      const all = frameShot({ x: 0, y: 0, w: page.offsetWidth, h: page.offsetHeight }, { ...view, x: vw * 0.38, w: vw * 0.62 - 40 });
      const shot = shotAt([...boxes.map((b) => frameShot(b, view)), all], t);
      page.style.transform = `translate(${shot.x.toFixed(1)}px, ${shot.y.toFixed(1)}px) scale(${shot.s.toFixed(4)})`;
      panels.forEach((p, i) => p.style.setProperty("--p", inkAt(i, t).toFixed(3)));
      setStep(Math.round(Math.max(0, t)));
    };
    const ask = () => { frame ||= requestAnimationFrame(draw); };
    draw();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    stage.addEventListener("change", ask);
    still.addEventListener("change", ask);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
      stage.removeEventListener("change", ask);
      still.removeEventListener("change", ask);
    };
  }, []);

  const goTo = (i: number) => {
    const section = root.current;
    if (!section) return;
    const top = section.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + ((section.offsetHeight - window.innerHeight) * i) / LAST, behavior: "smooth" });
  };

  return (
    <section ref={root} className={styles.strip} style={{ "--steps": LAST } as CSSProperties} aria-labelledby="story-title" data-end={step >= LAST || undefined}>
      <div className={styles.stage}>
        <h2 id="story-title" className="u-sr">The story of one report, in six panels</h2>
        <ol ref={sheet} className={styles.page}>
          {PANELS.map((p, i) => (
            <li key={p.short} className={styles.panel} data-wide={p.wide || undefined} data-low={p.low || undefined}>
              <svg viewBox={`0 0 ${p.wide ? 1240 : 900} 680`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">{p.art}</svg>
              <div className={styles.caption}><span aria-hidden="true">{i + 1}</span><h3>{p.title}</h3><p>{p.text}</p></div>
            </li>
          ))}
        </ol>
        <div className={styles.end}>
          <p className={styles.endTitle}>One bug, start to finish.</p>
          <p>Every panel is a step your team can look up later: who did it, when, and how it was checked. Including the fix that failed.</p>
          <div className="u-row"><ButtonLink href="/workspace/new" size="lg" kind="deep">Start a private program</ButtonLink><ButtonLink href="/learn/teams" size="lg" kind="plain" trail="arrow">Guide for teams</ButtonLink></div>
        </div>
        <nav className={styles.rail} aria-label="Panels">
          {PANELS.map((p, i) => <button key={p.short} type="button" aria-current={step === i ? "step" : undefined} data-past={step > i || undefined} onClick={() => goTo(i)}><i aria-hidden="true" />{p.short}</button>)}
          <button type="button" aria-current={step >= LAST ? "step" : undefined} onClick={() => goTo(LAST)}><i aria-hidden="true" />Whole page</button>
        </nav>
      </div>
    </section>
  );
}
