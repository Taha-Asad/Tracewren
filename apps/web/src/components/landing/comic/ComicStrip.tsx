"use client";

import { useEffect, useRef, useState, type CSSProperties, type TouchEvent } from "react";
import { Icon } from "@/components/ui/Icon";
import { ButtonLink } from "@/components/ui/Button";
import { frameShot, inkAt, inkInView, shotAt, type Box } from "./camera";
import styles from "./comic.module.css";
import { PANELS } from "./panels";

/** Must match the two media queries in comic.module.css that turn the page of panels into a stage. */
const MOVES = "(prefers-reduced-motion: no-preference) and (scripting: enabled)";
const WIDE = `(min-width: 1024px) and (min-height: 620px) and ${MOVES}`;
const PHONE = `(max-width: 1023px) and (min-height: 540px) and ${MOVES}`;
const LAST = PANELS.length;
/** The header covers this much: an ordinary bar on phones, a floating one above 960 px. */
const headerOf = (vw: number) => (vw > 960 ? 78 : 65);

/**
 * One report as a page of six panels. The page is pinned and scrolling moves a camera from panel to panel,
 * then back to show the whole page. Phones get the same camera over smaller, upright panels. In short windows
 * the panels stack and draw as they scroll in. Without scripts, or with reduced motion, everything is simply there.
 */
export function ComicStrip() {
  const root = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLOListElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLElement>(null);
  const down = useRef<HTMLButtonElement>(null);
  const finger = useRef<{ x: number; y: number } | null>(null);
  const [step, setStep] = useState(0);

  useEffect(() => {
    const section = root.current, page = sheet.current, stage = stageRef.current, end = endRef.current;
    if (!section || !page || !stage || !end) return;
    const wide = window.matchMedia(WIDE), phone = window.matchMedia(PHONE), still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const panels = Array.from(page.children) as HTMLElement[];
    let frame = 0;
    const inks: string[] = [];
    /** Writes only what changed: a new --p redraws every line of its panel. */
    const ink = (i: number, p: number) => { const v = p.toFixed(2); if (inks[i] !== v) panels[i].style.setProperty("--p", (inks[i] = v)); };

    let metrics: {
      vh: number;
      vw: number;
      track: number;
      shots: ReturnType<typeof frameShot>[];
    } | null = null;

    const measure = () => {
      if (!wide.matches && !phone.matches) {
        metrics = null;
        return;
      }
      const vh = stage.clientHeight;
      const vw = document.documentElement.clientWidth;
      const foot = (rail.current?.offsetHeight ?? 0) + (down.current?.offsetHeight ?? 0);
      const track = section.offsetHeight - vh;
      const side = phone.matches ? 12 : 40;
      const most = phone.matches ? 2 : 1.3;
      const HEADER = headerOf(vw);
      const view: Box = { x: side, y: HEADER + 12, w: vw - side * 2, h: vh - HEADER - foot - 20 };
      const boxes = panels.map((p) => ({ x: p.offsetLeft, y: p.offsetTop, w: p.offsetWidth, h: p.offsetHeight }));
      // The last shot leaves room for the closing words: beside the page, or under it on phones.
      const room = phone.matches ? { ...view, h: Math.max(90, end.offsetTop - HEADER - 32) } : { ...view, x: vw * 0.38, w: vw * 0.62 - 40 };
      const all = frameShot({ x: 0, y: 0, w: page.offsetWidth, h: page.offsetHeight }, room);
      metrics = { vh, vw, track, shots: [...boxes.map((b) => frameShot(b, view, most)), all] };
    };

    const draw = () => {
      frame = 0;
      if (still.matches) {
        page.style.transform = "";
        panels.forEach((_, i) => ink(i, 1));
        return;
      }
      const top = section.getBoundingClientRect().top;
      if (!wide.matches && !phone.matches) {
        page.style.transform = "";
        const vh = window.innerHeight;
        const tops = panels.map((p) => p.getBoundingClientRect().top);
        tops.forEach((pTop, i) => ink(i, inkInView(pTop, vh)));
        return;
      }
      if (!metrics) measure();
      if (!metrics) return;
      const t = top > 0 ? -top / metrics.vh : Math.min(1, -top / metrics.track) * LAST;
      const shot = shotAt(metrics.shots, t);
      page.style.transform = `translate(${shot.x.toFixed(1)}px, ${shot.y.toFixed(1)}px) scale(${shot.s.toFixed(4)})`;
      panels.forEach((_, i) => ink(i, inkAt(i, t)));
      setStep((prev) => {
        const next = Math.round(Math.max(0, t));
        return prev === next ? prev : next;
      });
    };
    const ask = () => { frame ||= requestAnimationFrame(draw); };
    const onResize = () => { metrics = null; ask(); };
    ask();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    wide.addEventListener("change", onResize);
    phone.addEventListener("change", onResize);
    still.addEventListener("change", onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", onResize);
      wide.removeEventListener("change", onResize);
      phone.removeEventListener("change", onResize);
      still.removeEventListener("change", onResize);
    };
  }, []);

  const goTo = (i: number) => {
    const section = root.current;
    if (!section) return;
    const top = section.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + ((section.offsetHeight - (stageRef.current?.clientHeight ?? window.innerHeight)) * i) / LAST, behavior: "smooth" });
  };

  // The panels move sideways on a phone, so a sideways swipe has to work too.
  const lift = (e: TouchEvent) => {
    const from = finger.current, to = e.changedTouches[0];
    finger.current = null;
    if (!from || !to || !window.matchMedia(PHONE).matches) return;
    const x = to.clientX - from.x, y = to.clientY - from.y;
    if (Math.abs(x) > 48 && Math.abs(x) > Math.abs(y) * 1.5) goTo(Math.min(LAST, Math.max(0, step + (x < 0 ? 1 : -1))));
  };

  return (
    <section ref={root} className={styles.strip} style={{ "--steps": LAST } as CSSProperties} aria-labelledby="story-title" data-end={step >= LAST || undefined}>
      <div ref={stageRef} className={styles.stage} onTouchStart={(e) => { const t = e.touches[0]; finger.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null; }} onTouchEnd={lift} onTouchCancel={() => { finger.current = null; }}>
        <h2 id="story-title" className="u-sr">The story of one report, in six panels</h2>
        <ol ref={sheet} className={styles.page}>
          {PANELS.map((p, i) => (
            <li key={p.short} className={styles.panel} data-wide={p.wide || undefined} data-low={p.low || undefined}>
              <svg viewBox={`0 0 ${p.wide ? 1240 : 900} 680`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">{p.art}</svg>
              <div className={styles.caption}><span aria-hidden="true">{i + 1}</span><h3>{p.title}</h3><p>{p.text}</p></div>
            </li>
          ))}
        </ol>
        <div ref={endRef} className={styles.end}>
          <p className={styles.endTitle}>One bug, start to finish.</p>
          <p>Every panel is a step your team can look up later: who did it, when, and how it was checked. Including the fix that failed.</p>
          <div className="u-row"><ButtonLink href="/workspace/new" size="lg" kind="deep">Start a private program</ButtonLink><ButtonLink href="/learn/teams" size="lg" kind="plain" trail="arrow">Guide for teams</ButtonLink></div>
        </div>
        <button ref={down} type="button" className={styles.down} onClick={() => goTo(Math.min(LAST, step + 1))}>Scroll down<Icon name="downArrow" size={20} weight={2.2} /></button>
        <nav ref={rail} className={styles.rail} aria-label="Panels">
          {PANELS.map((p, i) => <button key={p.short} type="button" aria-current={step === i ? "step" : undefined} data-past={step > i || undefined} onClick={() => goTo(i)}><i aria-hidden="true" /><span>{p.short}</span></button>)}
          <button type="button" aria-current={step >= LAST ? "step" : undefined} onClick={() => goTo(LAST)}><i aria-hidden="true" /><span>Whole page</span></button>
        </nav>
      </div>
    </section>
  );
}
