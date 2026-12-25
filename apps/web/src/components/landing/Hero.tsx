import { ButtonLink } from "@/components/ui/Button";
import { BRAND } from "@/lib/brand";
import { ArtLeft, ArtRight } from "./comic/HeroArt";
import { Wren } from "./comic/ink";
import styles from "./landing.module.css";

export function Hero() {
  return (
    <section className={styles.hero}>
      <div className={styles.heroArt} data-side="left"><ArtLeft /></div>
      <div className={styles.heroArt} data-side="right"><ArtRight /></div>
      <div className={styles.window}>
        <svg className={styles.perch} viewBox="-280 -470 560 470" aria-hidden="true" focusable="false"><Wren /></svg>
        <div className={styles.windowBar} aria-hidden="true"><i /><i /><svg viewBox="0 0 16 16"><path d="M1 1l14 14M15 1L1 15" /></svg></div>
        <div className={styles.windowBody}>
          <h1><span>Every bug has a story.</span> This one ends with proof.</h1>
          <p className="u-lead">{BRAND} is a private channel for reporting security problems. Reports are encrypted in the researcher’s browser, only your team can open them, and none is called verified until the fix has been tested again.</p>
          <div className="u-row"><ButtonLink href="/workspace/new" size="lg" kind="deep">Start a private program</ButtonLink><ButtonLink href="/programs" size="lg" kind="quiet">Report a vulnerability</ButtonLink></div>
        </div>
      </div>
      <p className={styles.scroll}>Scroll to follow the bug<svg viewBox="0 0 16 34" aria-hidden="true"><path d="M8 0v32M1 25l7 7 7-7" /></svg></p>
    </section>
  );
}
