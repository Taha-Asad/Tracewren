import { Icon } from "./Icon";

export type TrackEnd = "verified" | "timeout" | "stopped" | null;

export interface TrackState {
  /** 0 Reported, 1 Triage, 2 Fix, 3 Retest, 4 Closed. */
  at: number;
  /** How many fixes failed their retest. */
  loops?: number;
  /** verified closes solid; timeout stays open; stopped ends early without a fix. */
  end?: TrackEnd;
}

const NAMES = ["Reported", "Triage", "Fix", "Retest", "Closed"];

function stationState(i: number, { at, end }: TrackState): "done" | "now" | "ahead" | "open" {
  if (end === "verified") return "done";
  if (end === "timeout") return i < 4 ? "done" : "open";
  if (i < at || (i === at && end === "stopped")) return "done";
  if (i === at) return "now";
  return "ahead";
}

function endName(end?: TrackEnd) {
  return end === "verified" ? "Verified" : end === "timeout" ? "Closed, unverified" : "Closed";
}

function describe({ at, loops = 0, end }: TrackState) {
  const where = end === "verified" ? "Verified" : end === "timeout" ? "Closed without a retest" : end === "stopped" ? "Closed without a fix" : `Now at ${NAMES[at]}`;
  return loops ? `${where}. ${loops} failed ${loops === 1 ? "retest" : "retests"}.` : where;
}

/** The report's real path. Solid has happened, dashed has not, and every failed retest draws a line back to Fix. */
export function Track({ notes, ...state }: TrackState & { notes?: Array<string | null | undefined> }) {
  const last = state.end === "verified" || state.end === "timeout" ? 4 : state.at;
  return (
    <ol className="u-track" aria-label={describe(state)}>
      {NAMES.map((name, i) => {
        const s = stationState(i, state);
        return (
          <li key={name} data-state={s} data-past={i < last ? "" : undefined} aria-current={s === "now" ? "step" : undefined}>
            <span className="u-station">{s === "done" && <Icon name="check" size={16} weight={2.4} />}</span>
            <span className="u-track-name">{i === 4 ? endName(state.end) : name}</span>
            {notes?.[i] && <span className="u-track-note">{notes[i]}</span>}
          </li>
        );
      })}
      {!!state.loops && (
        <li className="u-loops" aria-hidden="true" style={{ padding: 0 }}>
          {Array.from({ length: state.loops }, (_, k) => (
            <span className="u-loop" key={k}><span>Attempt {k + 1} failed</span></span>
          ))}
        </li>
      )}
    </ol>
  );
}

/** Table-row version of the same path. */
export function MiniTrack(state: TrackState) {
  const { at, loops = 0, end } = state;
  const last = end === "verified" || end === "timeout" ? 4 : at;
  const x = (i: number) => 6 + i * 26.5;
  const y = loops ? 9 : 13;
  return (
    <svg className="u-mini" viewBox="0 0 118 26" role="img" aria-label={describe(state)}>
      <path d={`M${x(0)} ${y}H${x(last)}`} stroke="var(--c-action)" strokeWidth="2" />
      {last < 4 && end !== "stopped" && <path d={`M${x(last)} ${y}H${x(4)}`} stroke="var(--c-lineStrong)" strokeWidth="1.5" strokeDasharray="2 4" />}
      {loops > 0 && <path d={`M${x(3)} ${y + 7}V20Q${x(3)} 23 ${x(3) - 3} 23H${x(2) + 3}Q${x(2)} 23 ${x(2)} 20V${y + 8}`} fill="none" stroke="var(--c-emberFill)" strokeWidth="1.75" />}
      {NAMES.map((n, i) => {
        const s = stationState(i, state);
        const size = s === "ahead" ? 9 : 11;
        return (
          <g key={n}>
            <rect x={x(i) - size / 2} y={y - size / 2} width={size} height={size} rx="3" fill={s === "done" ? "var(--c-action)" : "var(--c-white)"} stroke={s === "ahead" ? "var(--c-lineStrong)" : "var(--c-action)"} strokeWidth={s === "ahead" ? 1.4 : 2} />
            {s === "now" && <rect x={x(i) - 2} y={y - 2} width="4" height="4" rx="1" fill="var(--c-accent)" />}
          </g>
        );
      })}
    </svg>
  );
}
