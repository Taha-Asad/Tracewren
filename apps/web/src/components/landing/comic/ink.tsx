import type { CSSProperties, ReactNode } from "react";
import styles from "./comic.module.css";

/**
 * The line kit of the landing page. Every object is drawn around its own 0,0 and placed with <At>.
 * `at` (0 to 0.5) is when a line starts drawing within its panel; the panel's --p runs from 0 to 1.
 */
const when = (at: number) => ({ "--at": at }) as CSSProperties;

type Ink = { d: string; at?: number; solid?: boolean; bug?: boolean; dim?: boolean };
/** One stroke. `solid` hides what is behind the shape, so objects overlap like cut paper. */
export function Line({ d, at = 0, solid, bug, dim }: Ink) {
  return <path d={d} pathLength={1} className={styles.line} data-solid={solid || undefined} data-bug={bug || undefined} data-dim={dim || undefined} style={when(at)} />;
}

export function At({ x = 0, y = 0, s = 1, r = 0, dim, children }: { x?: number; y?: number; s?: number; r?: number; dim?: boolean; children: ReactNode }) {
  return <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`} className={dim ? styles.far : undefined}>{children}</g>;
}

/** Large outlined lettering, the sound of a panel. `edge` leaves it out where phones would cut it in half. */
export function Sound({ x, y, size = 150, r = 0, bug, edge, anchor = "start", children }: { x: number; y: number; size?: number; r?: number; bug?: boolean; edge?: boolean; anchor?: "start" | "middle" | "end"; children: string }) {
  return <text x={x} y={y} fontSize={size} textAnchor={anchor} transform={`rotate(${r} ${x} ${y})`} className={styles.sound} data-bug={bug || undefined} data-edge={edge || undefined}>{children}</text>;
}

export function Words({ x, y, size = 20, mono, dim, edge, anchor = "start", children }: { x: number; y: number; size?: number; mono?: boolean; dim?: boolean; edge?: boolean; anchor?: "start" | "middle" | "end"; children: string }) {
  return <text x={x} y={y} fontSize={size} textAnchor={anchor} className={styles.words} data-mono={mono || undefined} data-dim={dim || undefined} data-edge={edge || undefined}>{children}</text>;
}

const both = (d: string) => `${d}${d.replace(/([MLC])([^MLC]*)/g, (_, c: string, n: string) => c + n.trim().split(/[ ,]+/).map((v, i) => (i % 2 ? v : String(-Number(v)))).join(" "))}`;

/** The bug. It stays in the seal colour until somebody proves it is gone. */
export function Beetle({ at = 0, caught }: { at?: number; caught?: boolean }) {
  const bug = !caught;
  return (
    <g>
      <Line bug={bug} at={at + 0.12} d={both("M30 4 L50 -6 L57 -24M34 28 L58 27 L69 38M28 52 L47 62 L51 82")} />
      <Line bug={bug} at={at + 0.12} d={both("M7 -53 C9 -67 19 -73 30 -69")} />
      <Line solid bug={bug} at={at} d="M-13 -40C-14 -58 14 -58 13 -40Z" />
      <Line solid bug={bug} at={at} d="M-26 -14C-25 -36 -14 -43 0 -43C14 -43 25 -36 26 -14Z" />
      <Line solid bug={bug} at={at} d="M0 -16C27 -17 35 6 35 27C35 57 18 74 0 74C-18 74 -35 57 -35 27C-35 6 -27 -17 0 -16Z" />
      <Line bug={bug} at={at + 0.1} d="M0 -16V74M-17 10a5 5 0 1 0 .1 0M17 10a5 5 0 1 0 .1 0M-16 40a5 5 0 1 0 .1 0M16 40a5 5 0 1 0 .1 0" />
    </g>
  );
}

/** The wren from the logo, solid, so it always reads first. */
export function Wren({ flip }: { flip?: boolean }) {
  return (
    <g transform={`${flip ? "scale(-1 1) " : ""}translate(-416 -569)`}>
      <path className={styles.wren} d="M186 135C162 136 149 188 170 219L240 319C240 335 242 350 247 364C262 352 286 324 308 306L206 151C200 141 195 135 186 135ZM676 233C668 227 640 227 610 230C592 212 565 197 531 197C465 197 440 245 402 272C360 290 320 306 288 343C262 371 240 390 207 398C216 405 240 408 270 408C330 408 420 386 465 342A22 22 0 1 1 478 349C430 398 350 419 269 422C289 450 315 473 352 486L397 549C380 552 361 557 361 569H463C462 553 440 553 428 547C416 535 398 515 393 496H410C430 520 462 547 483 567H560C553 549 520 551 498 545C480 533 459 512 447 494C495 485 527 463 552 436C586 398 588 350 603 303C612 275 640 245 676 233ZM563.5 232A18 18 0 1 0 563.6 232Z" />
    </g>
  );
}

/** A specimen jar, 210 wide. `lid` lifts it off. */
export function Jar({ at = 0, lid = 0, open, sealed, children }: { at?: number; lid?: number; /** Drawn without its lid. */ open?: boolean; sealed?: boolean; children?: ReactNode }) {
  return (
    <g>
      <Line solid at={at} d="M-76 -92C-76 -72 -104 -70 -104 -40V112C-104 134 -92 146 -70 146H70C92 146 104 134 104 112V-40C104 -70 76 -72 76 -92Z" />
      {children}
      <Line at={at + 0.15} d="M-84 -30V64M-84 82V96" />
      {!open && <g transform={`translate(${lid * 0.6} ${-lid}) rotate(${lid / 6})`}>
        <Line solid at={at + 0.05} d="M-90 -132H90V-92H-90Z" />
        <Line at={at + 0.15} d="M-66 -132V-92M-42 -132V-92M-18 -132V-92M18 -132V-92M42 -132V-92M66 -132V-92" />
        {sealed && <At y={-112} s={0.72}><Padlock at={at + 0.2} /></At>}
      </g>}
    </g>
  );
}

export function Padlock({ at = 0, open }: { at?: number; open?: boolean }) {
  return <g><Line at={at + 0.05} d={open ? "M-22 -8V-34A22 22 0 0 1 20 -42" : "M-22 -8V-28A22 22 0 0 1 22 -28V-8"} /><Line solid at={at} d="M-36 -8H36V46H-36Z" /><Line at={at + 0.1} d="M0 12a7 7 0 1 0 .1 0M0 26V36" /></g>;
}

export function Key({ at = 0 }: { at?: number }) {
  return <g><Line solid at={at} d="M30 -11H238V11H222V40H200V11H184V30H164V11H30Z" /><Line solid at={at} d="M0 -46A46 46 0 1 0 .1 -46Z" /><Line solid at={at + 0.08} d="M0 -22A22 22 0 1 0 .1 -22Z" /></g>;
}

export function Drum({ w = 190, h = 210, at = 0, bands = 2 }: { w?: number; h?: number; at?: number; bands?: number }) {
  const r = w / 2, e = w * 0.13;
  const rim = (y: number) => `M${-r} ${y}A${r} ${e} 0 0 0 ${r} ${y}`;
  return <g><Line solid at={at} d={`M${-r} 0V${h}A${r} ${e} 0 0 0 ${r} ${h}V0A${r} ${e} 0 0 0 ${-r} 0Z`} /><Line at={at + 0.05} d={rim(0)} />{Array.from({ length: bands }, (_, i) => <Line key={i} at={at + 0.12 + i * 0.05} d={rim((h * (i + 1)) / (bands + 1))} />)}</g>;
}

export function Frame({ w, h, at = 0, children }: { w: number; h: number; at?: number; children?: ReactNode }) {
  return <g><Line solid at={at} d={`M0 0H${w}V${h}H0Z`} /><Line at={at + 0.08} d={`M0 38H${w}M22 12a7 7 0 1 0 .1 0M46 12a7 7 0 1 0 .1 0M${w - 28} 12l14 14m0 -14l-14 14`} />{children}</g>;
}

/** Stepped tiles; `rows` are how many tiles each row holds. */
export function Tiles({ rows, size = 34, left, at = 0 }: { rows: number[]; size?: number; left?: boolean; at?: number }) {
  return <Line at={at} d={rows.map((n, r) => Array.from({ length: n }, (_, c) => `M${(left ? -1 - c : c) * size} ${r * size}h${size}v${size}h${-size}z`).join("")).join("")} />;
}

export function Sights({ r = 70, at = 0, bug }: { r?: number; at?: number; bug?: boolean }) {
  return <Line bug={bug} at={at} d={`M0 ${-r}A${r} ${r} 0 1 0 .1 ${-r}M0 ${-r * 0.55}A${r * 0.55} ${r * 0.55} 0 1 0 .1 ${-r * 0.55}M0 ${-r * 1.35}V${-r * 0.4}M0 ${r * 0.4}V${r * 1.35}M${-r * 1.35} 0H${-r * 0.4}M${r * 0.4} 0H${r * 1.35}`} />;
}

export function Clock({ r = 60, at = 0 }: { r?: number; at?: number }) {
  return <g><Line solid at={at} d={`M0 ${-r}A${r} ${r} 0 1 0 .1 ${-r}Z`} /><Line at={at + 0.12} d={`M0 ${-r * 0.62}V0L${r * 0.42} ${r * 0.26}M0 ${-r}v10M0 ${r}v-10M${-r} 0h10M${r} 0h-10M-12 ${-r - 14}h24M0 ${-r - 14}v14`} /></g>;
}

/** The record: a roll that only gets longer. */
export function Roll({ w = 190, h = 250, at = 0, entries = 4 }: { w?: number; h?: number; at?: number; entries?: number }) {
  return (
    <g>
      <Line solid at={at} d={`M0 0H${w}V${h}A22 22 0 0 1 ${w - 22} ${h + 22}H-26A22 22 0 0 0 -4 ${h}H0Z`} />
      <Line at={at + 0.06} d={`M-26 ${h + 22}A22 22 0 0 1 -48 ${h}H${w - 44}A22 22 0 0 0 ${w - 22} ${h + 22}`} />
      <Line at={at + 0.14} d={Array.from({ length: entries }, (_, i) => { const y = 34 + i * 48; return `M24 ${y - 7}a7 7 0 1 0 .1 0M48 ${y}H${w - (i % 2 ? 52 : 26)}${i < entries - 1 ? `M24 ${y + 7}V${y + 41}` : ""}`; }).join("")} />
    </g>
  );
}

export function Sheets({ at = 0 }: { at?: number }) {
  return <g><Line solid at={at + 0.1} d="M36 -36H146V84H36Z" /><Line solid at={at + 0.05} d="M18 -18H128V102H18Z" /><Line solid at={at} d="M0 0H110V120H0Z" /><Line at={at + 0.15} d="M18 28H70M18 50H92M18 72H84M18 94H56" /></g>;
}

export function Glass({ r = 90, at = 0 }: { r?: number; at?: number }) {
  return <g><Line at={at} d={`M0 ${-r}A${r} ${r} 0 1 0 .1 ${-r}M0 ${-r - 14}A${r + 14} ${r + 14} 0 1 0 .1 ${-r - 14}`} /><Line solid at={at + 0.1} d={`M${r * 0.78} ${r * 0.9}L${r * 0.9} ${r * 0.78}L${r * 1.9} ${r * 1.78}L${r * 1.78} ${r * 1.9}Z`} /></g>;
}

export function Commits({ at = 0 }: { at?: number }) {
  return <Line at={at} d="M0 -9a9 9 0 1 0 .1 0M0 9V71M0 71a9 9 0 1 0 .1 0M0 89V171M0 171a9 9 0 1 0 .1 0M9 80C50 80 56 96 56 122M56 122a9 9 0 1 0 .1 0M56 140C56 166 44 180 9 180" />;
}

export function Bricks({ w, h, at = 0 }: { w: number; h: number; at?: number }) {
  const rh = 42, bw = 104; let d = `M0 0H${w}V${h}H0Z`;
  for (let r = 0; r * rh < h; r++) { if (r) d += `M0 ${r * rh}H${w}`; for (let x = r % 2 ? bw / 2 : bw; x < w; x += bw) d += `M${x} ${r * rh}V${Math.min(h, (r + 1) * rh)}`; }
  return <Line solid at={at} d={d} />;
}
