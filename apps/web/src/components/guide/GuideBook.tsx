"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useMediaQuery } from "@mantine/hooks";
import { Button, ButtonLink } from "@/components/ui/Button";
import { BRAND } from "@/lib/brand";
import { lastPage, stepFrom, turnedAt, visiblePages } from "./turning";
import { CoverArt, PAGES, type GuidePage } from "./pages";
import styles from "./guide.module.css";

const TOTAL = PAGES.length + 2;
const LAST = lastPage(TOTAL);

function Inside({ page, number, goTo }: { page: GuidePage; number: number; goTo: (n: number) => void }) {
  return (
    <div className={styles.inside}>
      {page.art && <svg className={styles.art} viewBox="0 0 480 240" aria-hidden="true" focusable="false">{page.art}</svg>}
      <h2>{page.title}</h2>
      {page.text && <p className="u-lead">{page.text}</p>}
      {page.points && <ul>{page.points.map((p) => <li key={p}>{p}</li>)}</ul>}
      {page.terms && <dl>{page.terms.map(([term, what]) => <div key={term}><dt>{term}</dt><dd>{what}</dd></div>)}</dl>}
      {number === 1 && <ol className={styles.contents}>{PAGES.map((p, i) => i > 0 && <li key={p.title} data-minor={(p.part && p.part === PAGES[i - 1].part) || undefined}>{p.part && p.part !== PAGES[i - 1].part && <b>{p.part}</b>}<button type="button" onClick={() => goTo(i + 1)}><span>{p.title}</span><i aria-hidden="true" />{i + 1}</button></li>)}</ol>}
      {page.link && <ButtonLink href={page.link.href} kind="plain" trail="arrow">{page.link.label}</ButtonLink>}
      <p className={styles.folio}><span>{page.part ?? "The field guide"}</span><span>{number}</span></p>
    </div>
  );
}

/**
 * A booklet. Two pages of the text share a leaf, and a turned leaf swings over the spine. Wide screens show both
 * open pages; phones show one, and the book slides so that the page being read is the one in view.
 */
export function GuideBook() {
  const wide = useMediaQuery("(min-width: 1000px)", true);
  const [at, setAt] = useState(0);
  const [from, setFrom] = useState(0);
  const [live, setLive] = useState(false);
  const desk = useRef<HTMLElement>(null);
  const swipe = useRef<[number, number] | null>(null);
  const turned = turnedAt(at), seen = visiblePages(at, wide, TOTAL);

  const goTo = (n: number) => {
    setFrom(turned); setLive(true); setAt(Math.min(LAST, Math.max(0, n)));
    // On phones a page can be taller than the screen: the next one starts at its top.
    const top = desk.current?.getBoundingClientRect().top ?? 0;
    if (!wide && top < 0) desk.current?.scrollIntoView({ block: "start" });
  };
  const step = (by: 1 | -1) => goTo(stepFrom(at, by, wide, TOTAL));

  useEffect(() => {
    const open = () => {
      const i = PAGES.findIndex((p) => p.anchor && `#${p.anchor}` === window.location.hash);
      if (i >= 0) { setLive(true); setAt(i + 1); }
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);

  const faces: ReactNode[] = [
    <div key="front" className={styles.cover}><CoverArt /><h1>The field guide</h1><p>How a bug gets reported, sealed, fixed and proven. For the people who find them and the people who fix them.</p><p className={styles.folio}><span>{BRAND}</span></p></div>,
    ...PAGES.map((p, i) => <Inside key={p.title} page={p} number={i + 1} goTo={goTo} />),
    <div key="back" className={styles.cover}><CoverArt caught /><h2>That’s the whole book.</h2><p>Now try it for real.</p><div className={styles.ways}><ButtonLink href="/programs" size="lg" kind="deep">I found something</ButtonLink><ButtonLink href="/workspace/new" size="lg" kind="deep">I run a program</ButtonLink></div><Button kind="plain" onClick={() => goTo(0)}>Close the book</Button></div>,
  ];
  const leaves = Array.from({ length: TOTAL / 2 }, (_, i) => i);
  const where = at === 0 ? "Front cover" : at === LAST ? "Back cover" : seen.length === 2 ? `Pages ${seen[0]} and ${seen[1]} of ${PAGES.length}` : `Page ${at} of ${PAGES.length}`;

  return (
    <section ref={desk} className={styles.desk} aria-roledescription="book" aria-label="The field guide"
      onKeyDown={(e) => { if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); }}
      onTouchStart={(e) => { swipe.current = [e.touches[0].clientX, e.touches[0].clientY]; }}
      onTouchEnd={(e) => { const s = swipe.current; swipe.current = null; if (!s) return; const x = e.changedTouches[0].clientX - s[0], y = e.changedTouches[0].clientY - s[1]; if (Math.abs(x) > 48 && Math.abs(x) > Math.abs(y) * 1.6) step(x < 0 ? 1 : -1); }}>
      <div className={styles.frame}>
        <div className={styles.book} data-live={live || undefined} data-side={at % 2 ? "left" : "right"} data-shut={at === 0 ? "front" : at === LAST ? "back" : undefined}>
          {leaves.map((i) => {
            const over = i < turned;
            return (
              <div key={i} className={styles.leaf} data-over={over || undefined} style={{ "--z": over ? i + 1 : leaves.length - i, "--d": Math.max(0, over ? i - from : from - 1 - i) } as CSSProperties}>
                {[i * 2, i * 2 + 1].map((n) => <div key={n} className={styles.page} data-back={n % 2 === 1 || undefined} inert={live && !seen.includes(n)}>{faces[n]}</div>)}
              </div>
            );
          })}
        </div>
      </div>
      <div className={styles.controls}>
        <Button size="lg" kind="quiet" icon="back" disabled={at === 0} onClick={() => step(-1)}>Back</Button>
        <p role="status">{where}</p>
        <Button size="lg" kind="deep" disabled={at === LAST} onClick={() => step(1)}>{at === 0 ? "Open the book" : "Turn the page"}</Button>
      </div>
    </section>
  );
}
