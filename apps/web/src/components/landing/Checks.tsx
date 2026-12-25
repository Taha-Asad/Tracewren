"use client";

import { useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { BRAND } from "@/lib/brand";
import { At, Beetle, Jar } from "./comic/ink";
import { Inked } from "./Inked";
import styles from "./checks.module.css";

const KEY = "7B4E 912C FA82 19D4 53C0 A1E6 0F7D 2B96 C418 E05A 3D71 9F2E 6A8B D304 57CE 88B2".split(" ");
const SWAPPED = 9;
/** What happened, what a forger would write instead, the code, and the code after tampering. */
const CHAIN = [
  ["Report arrived", "Report arrived late", "5d02 8e71", "e8b1 330f"],
  ["Retest failed", "Retest passed", "a19c 40b7", "07d4 c2a9"],
  ["Second fix linked", "No second fix", "b7e4 1c08", "91f0 6be3"],
  ["Verified by the researcher", "Verified by the team", "03fa d215", "cc58 7a1d"],
] as const;
const ENDS = [["Verified by the researcher", "The person who found it tested the fix."], ["Verified by the team", "Somebody on the team tested it."], ["Closed, never retested", "Nobody checked. It says so for good."]] as const;

const nth = (i: number) => ({ "--i": i }) as CSSProperties;

function KeyCard({ where, swapped }: { where: string; swapped?: boolean }) {
  return <div className={styles.key}><small>{where}</small><code>{KEY.map((g, i) => <span key={g} style={nth(i)} data-wrong={(swapped && i === SWAPPED) || undefined}>{swapped && i === SWAPPED ? "E85A" : g}</span>)}</code></div>;
}

/** Three checks as cards that stack while scrolling. Each one can be broken on purpose. */
export function CheckIt() {
  const [swapped, setSwapped] = useState(false);
  const [forged, setForged] = useState<number | null>(null);
  return (
    <section className={`u-wrap ${styles.section}`}>
      <div className={styles.head}><h2>Go on, try to cheat.</h2><p className="u-lead u-soft">Three checks anyone can run without asking us. Break one and see what gives you away.</p></div>
      <div className={styles.stack}>
        <Inked as="article" className={styles.card} style={nth(0)}>
          <div className={styles.words}>
            <h3>Fake a key.</h3>
            <p>Every program shows its key here and on its own site. The two must match.</p>
            <Button size="lg" onClick={() => setSwapped(!swapped)}>{swapped ? "Put it back" : "Swap one group"}</Button>
          </div>
          <div className={styles.keys}>
            <KeyCard where={BRAND} /><KeyCard where="northstar.example" swapped={swapped} />
            <p className={styles.verdict} data-bad={swapped || undefined} role="status"><Icon name={swapped ? "warn" : "check"} size={24} />{swapped ? "One group is different. Do not send." : "All 16 match. Safe to send."}</p>
          </div>
        </Inked>
        <Inked as="article" className={styles.card} style={nth(1)}>
          <div className={styles.words}>
            <h3>Rewrite history.</h3>
            <p>Every entry carries the code of the one before it. Tap an entry to change it.</p>
            <p className={styles.verdict} data-bad={forged !== null || undefined} role="status"><Icon name={forged === null ? "check" : "warn"} size={24} />{forged === null ? "All four codes follow on." : forged === 3 ? "The last code no longer fits." : `The codes break from entry ${forged + 1} on.`}</p>
          </div>
          <ol className={styles.chain}>
            {CHAIN.map(([what, lie, code, broken], i) => {
              const off = forged !== null && i >= forged;
              return <li key={what} style={nth(i)} data-off={off || undefined}><button type="button" aria-pressed={forged === i} onClick={() => setForged(forged === i ? null : i)}><span>{forged === i ? lie : what}</span><code>{off ? broken : code}</code></button></li>;
            })}
          </ol>
        </Inked>
        <Inked as="article" className={styles.card} style={nth(2)}>
          <div className={styles.words}><h3>Call it fixed.</h3><p>You can close a report without a retest. You just can’t hide it.</p></div>
          <ul className={styles.ends}>
            {ENDS.map(([name, why], i) => (
              <li key={name}>
                <svg viewBox="-150 -220 300 380" aria-hidden="true" focusable="false">
                  {i < 2 ? <Jar sealed at={i * 0.1}><At y={50} r={i ? -28 : 16} s={0.95}><Beetle caught at={i * 0.1 + 0.15} /></At></Jar> : <><Jar lid={44} at={0.2} /><g className={styles.loose}><At x={20} y={-46} r={-24} s={1.05}><Beetle at={0.25} /></At></g></>}
                </svg>
                <div><strong>{name}</strong><p>{why}</p></div>
              </li>
            ))}
          </ul>
        </Inked>
      </div>
      <p className={`u-sm u-soft ${styles.note}`}>The key, codes and domain above are examples.</p>
    </section>
  );
}
