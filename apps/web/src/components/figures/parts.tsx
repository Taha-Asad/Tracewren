/** The shapes every diagram is built from, on a 320 by 200 grid. */
export function Doc({ x, y, w = 76, h = 96, lines = 4, ghost }: { x: number; y: number; w?: number; h?: number; lines?: number; ghost?: boolean }) {
  const inner = w - 24;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="6" className={ghost ? "fig-ghost" : "fig-card"} />
      {!ghost && <path className="fig-trace" d={`M${x + 12} ${y + 17}h${inner * 0.55}`} />}
      {!ghost && <path className="fig-text" d={Array.from({ length: lines }, (_, i) => `M${x + 13} ${y + 34 + i * 14}h${inner * [0.96, 0.8, 0.9, 0.5][i % 4]}`).join("")} />}
    </g>
  );
}

/** The same sheet after sealing: rows of blocks where the words were. */
export function Sealed({ x, y, w = 76, h = 96 }: { x: number; y: number; w?: number; h?: number }) {
  const step = (w - 22) / 6;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="6" className="fig-card" />
      <path className="fig-line" d={Array.from({ length: 5 }, (_, r) => Array.from({ length: 6 }, (_, c) => ((r * 5 + c * 3) % 4 === 0 ? "" : `M${(x + 12 + c * step).toFixed(1)} ${y + 18 + r * 15}h${(step * 0.55).toFixed(1)}`)).join("")).join("")} />
    </g>
  );
}

export function Lock({ x, y, open }: { x: number; y: number; open?: boolean }) {
  return (
    <g>
      <path className="fig-trace" d={open ? `M${x + 7} ${y + 14}v-6a8 8 0 0 1 15 -4` : `M${x + 7} ${y + 14}v-5a8 8 0 0 1 16 0v5`} />
      <rect x={x} y={y + 14} width="30" height="23" rx="5" className="fig-navy" />
      <circle cx={x + 15} cy={y + 25} r="3" className="fig-ring" />
    </g>
  );
}

export function Screen({ x, y, w = 120, h = 88 }: { x: number; y: number; w?: number; h?: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="7" className="fig-card" />
      <path className="fig-line" d={`M${x} ${y + 20}h${w}M${x + 10} ${y + 10}h.1M${x + 17} ${y + 10}h.1M${x + 24} ${y + 10}h.1`} />
    </g>
  );
}

export function Key({ x, y, faint }: { x: number; y: number; faint?: boolean }) {
  return <path className={faint ? "fig-line" : "fig-trace"} d={`M${x + 18} ${y}a9 9 0 1 0 .01 0M${x + 27} ${y + 9}h27v8M${x + 45} ${y + 9}v6`} />;
}

export function Person({ x, y }: { x: number; y: number }) {
  return <path className="fig-card" d={`M${x} ${y - 15}a9 9 0 1 0 .01 0M${x - 17} ${y + 26}c0 -28 34 -28 34 0z`} />;
}

export function Ring({ x, y, r = 6 }: { x: number; y: number; r?: number }) {
  return <circle cx={x} cy={y} r={r} className="fig-ring" />;
}

export function Node({ x, y }: { x: number; y: number }) {
  return <circle cx={x} cy={y} r="5.5" className="fig-navy" />;
}

export type Tone = "good" | "bad" | "wait";
/** A result: check, cross or clock hands. The shape says it, the colour only repeats it. */
export function Result({ x, y, tone }: { x: number; y: number; tone: Tone }) {
  const mark = { good: `M${x - 5} ${y + 0.5}l3.5 3.5l7 -8`, bad: `M${x - 4} ${y - 4}l8 8M${x + 4} ${y - 4}l-8 8`, wait: `M${x} ${y - 6}v6l4 3` }[tone];
  return <g><circle cx={x} cy={y} r="12" className={`fig-${tone}`} /><path className="fig-mark" d={mark} /></g>;
}
