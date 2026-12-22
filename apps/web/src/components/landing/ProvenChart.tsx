import styles from "./landing.module.css";

const SHIPPED = [1, 2, 4, 5, 7, 9, 10, 12, 14, 15, 17, 18];
const PROVEN = [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15];
const CAME_BACK = [3, 7];
const SUMMARY = "Running totals over 12 weeks in a sample workspace: 18 fixes shipped and 15 proven. Two fixes failed their retest, in weeks 4 and 8, and were not counted.";

/** Steps, because a fix either counts or it does not. */
function geometry(width: number, height: number, left: number, right: number) {
  const base = height - 34;
  const x = (i: number) => left + ((width - left - right) * i) / 12;
  const y = (v: number) => base - ((base - 8) * v) / 20;
  const line = (values: number[]) => values.map((v, i) => `${i ? "V" : `M${x(0)} `}${y(v)}H${x(i + 1)}`).join("");
  const back = PROVEN.map((v, i) => `${i === 11 ? `L${x(12)} ` : "V"}${y(v)}H${x(i)}`).reverse();
  return { base, x, y, shipped: line(SHIPPED), proven: line(PROVEN), gap: `${line(SHIPPED)}${back.join("")}Z` };
}

export function ProvenChart() {
  const w = geometry(1376, 640, 32, 236);
  const p = geometry(350, 260, 24, 96);
  const call = { x: w.x(7.5), y: w.y(12) };
  return (
    <>
      <svg className={`${styles.chart} ${styles.chartWide}`} viewBox="0 0 1376 640" role="img" aria-label={SUMMARY}>
        {[0, 5, 10, 15, 20].map((v) => (
          <g key={v}>
            <path d={`M${v < 15 ? 32 : 640} ${w.y(v)}H${w.x(12)}`} stroke={v ? "var(--c-line)" : "var(--c-lineStrong)"} />
            {v < 15 && <text x="0" y={w.y(v) + 4}>{v}</text>}
          </g>
        ))}
        <path d={w.gap} fill="var(--c-accentSoft)" opacity="0.55" />
        <path d={w.shipped} fill="none" stroke="var(--c-accent)" strokeWidth="2.5" strokeLinejoin="round" />
        <path d={w.proven} fill="none" stroke="var(--c-action)" strokeWidth="4" strokeLinejoin="round" />
        <path d={`M${call.x} ${call.y + 12}V${call.y + 150}`} stroke="var(--c-ember)" strokeWidth="1.5" />
        <rect x={call.x + 8} y={call.y + 108} width="268" height="54" rx="8" fill="var(--c-canvas)" />
        <text className="mid" x={call.x + 18} y={call.y + 130} style={{ fontWeight: 600, fill: "var(--c-ember)" }}>This one came back</text>
        <text className="mid" x={call.x + 18} y={call.y + 151} style={{ fill: "var(--c-ink)" }}>The retest failed, so it was not counted.</text>
        {CAME_BACK.map((i) => <rect key={i} x={w.x(i + 0.5) - 8} y={w.y(SHIPPED[i]) - 8} width="16" height="16" rx="5" fill="var(--c-emberFill)" stroke="var(--c-canvas)" strokeWidth="2" />)}
        {SHIPPED.map((_, i) => <text key={i} x={w.x(i) + 4} y={w.base + 24}>Week {i + 1}</text>)}
        <text className="big" x={w.x(12) + 14} y={w.y(18) + 6} style={{ font: "600 20px var(--font-sans)", fill: "var(--c-teal)" }}>18 shipped</text>
        <text className="mid" x={w.x(12) + 14} y={w.y(18) + 28}>Your team says it is fixed</text>
        <text className="big" x={w.x(12) + 14} y={w.y(15) + 6} style={{ font: "600 20px var(--font-sans)", fill: "var(--c-ink)" }}>15 proven</text>
        <text className="mid" x={w.x(12) + 14} y={w.y(15) + 28}>Someone tested it live</text>
      </svg>
      <svg className={`${styles.chart} ${styles.chartPhone}`} viewBox="0 0 350 260" role="img" aria-label={SUMMARY}>
        {[0, 5, 10, 15, 20].map((v) => <g key={v}><path d={`M24 ${p.y(v)}H${p.x(12)}`} stroke={v ? "var(--c-line)" : "var(--c-lineStrong)"} /><text x="0" y={p.y(v) + 4}>{v}</text></g>)}
        <path d={p.gap} fill="var(--c-accentSoft)" opacity="0.55" />
        <path d={p.shipped} fill="none" stroke="var(--c-accent)" strokeWidth="2.5" />
        <path d={p.proven} fill="none" stroke="var(--c-action)" strokeWidth="3.5" />
        {CAME_BACK.map((i) => <rect key={i} x={p.x(i + 0.5) - 7} y={p.y(SHIPPED[i]) - 7} width="14" height="14" rx="4" fill="var(--c-emberFill)" stroke="var(--c-canvas)" strokeWidth="2" />)}
        {[0, 5, 11].map((i) => <text key={i} x={p.x(i)} y={p.base + 24}>Week {i + 1}</text>)}
        <text x={p.x(12) + 12} y={p.y(18) + 5} style={{ fill: "var(--c-teal)", fontWeight: 500 }}>18 shipped</text>
        <text x={p.x(12) + 12} y={p.y(15) + 5} style={{ fill: "var(--c-ink)", fontWeight: 500 }}>15 proven</text>
      </svg>
    </>
  );
}
