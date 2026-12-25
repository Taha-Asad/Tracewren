"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/Icon";
import { At, Beetle, Commits, Glass, Jar, Key, Line, Wren } from "./comic/ink";
import { Inked } from "./Inked";
import styles from "./voices.module.css";

/** Made-up quotes: nobody has been quoted, so each is signed with a role and the section says what they are. */
const VOICES: Array<{ quote: string; who: string; where: string; art: ReactNode }> = [
  { quote: "I sent it as a guest, kept one small file, and got to say whether the fix worked.", who: "A researcher", where: "reports in the evenings", art: <><At x={56} y={62} s={0.5}><Beetle /></At><At x={56} y={60} s={0.44}><Glass /></At></> },
  { quote: "The first fix failed and the record says so. That is why I believe the second one.", who: "A security lead", where: "at a payments company", art: <At x={65} y={70} s={0.36}><Jar sealed><At y={50}><Beetle caught /></At></Jar></At> },
  { quote: "I pick the commit, say it is live, and stop chasing people for an answer.", who: "A developer", where: "on a team of six", art: <At x={36} y={20} s={0.5}><Commits /></At> },
  { quote: "The provider can’t read our reports. That was a short talk with legal, for once.", who: "A founder", where: "with a first program", art: <At x={34} y={66} s={0.4}><Key /></At> },
];

/** The quotes slide sideways: by finger, by trackpad, or one at a time with the two arrows. */
export function Voices() {
  const track = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState({ first: 0, shown: 1, start: true, end: false });
  useEffect(() => {
    const row = track.current;
    if (!row) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const lead = (row.children[0] as HTMLElement).offsetLeft, lefts = Array.from(row.children, (c) => Math.abs((c as HTMLElement).offsetLeft - lead - row.scrollLeft));
      setAt({ first: lefts.indexOf(Math.min(...lefts)), shown: Math.max(1, Math.floor(row.clientWidth / (row.children[0] as HTMLElement).offsetWidth) || 1), start: row.scrollLeft < 8, end: row.scrollLeft + row.clientWidth > row.scrollWidth - 8 });
    };
    const ask = () => { frame ||= requestAnimationFrame(read); };
    ask();
    row.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    return () => { cancelAnimationFrame(frame); row.removeEventListener("scroll", ask); window.removeEventListener("resize", ask); };
  }, []);
  const slide = (by: 1 | -1) => {
    const row = track.current, cards = row?.children;
    if (!row || !cards) return;
    const next = cards[Math.min(cards.length - 1, Math.max(0, at.first + by))] as HTMLElement;
    row.scrollTo({ left: next.offsetLeft - (cards[0] as HTMLElement).offsetLeft, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  return (
    <section className={styles.voices} aria-labelledby="voices-title">
      <Inked className={`u-wrap ${styles.wall}`}>
        <div className={styles.head}>
          <h2 id="voices-title">What it should feel like.</h2>
          <p>Example quotes, written by us to show who this is for. They are not from real customers.</p>
          <svg viewBox="0 0 420 250" aria-hidden="true" focusable="false"><Line d="M0 226H420" /><At x={120} y={226} s={0.4}><Wren /></At><At x={318} y={152} s={0.66}><Jar sealed at={0.2}><At y={50}><Beetle at={0.3} /></At></Jar></At></svg>
        </div>
        <div className={styles.slides} role="group" aria-roledescription="carousel" aria-labelledby="voices-title">
        <ul ref={track} tabIndex={0} aria-label="Example quotes">
          {VOICES.map((v) => (
            <li key={v.who}>
              <figure>
                <svg viewBox="0 0 130 130" aria-hidden="true" focusable="false">{v.art}</svg>
                <blockquote>{v.quote}</blockquote>
                <figcaption><strong>{v.who}</strong>{v.where}</figcaption>
              </figure>
            </li>
          ))}
        </ul>
        <div className={styles.steer}>
          <span className={styles.marks} aria-hidden="true">{VOICES.map((v, i) => <i key={v.who} data-here={(i >= at.first && i < at.first + at.shown) || undefined} />)}</span>
          <button type="button" aria-label="Previous quote" disabled={at.start} onClick={() => slide(-1)}><Icon name="back" /></button>
          <button type="button" aria-label="Next quote" disabled={at.end} onClick={() => slide(1)}><Icon name="arrow" /></button>
        </div>
        </div>
      </Inked>
    </section>
  );
}
