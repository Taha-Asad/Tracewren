"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { graphDays, graphMonths, periods, within, type Period, type Thanks } from "@/lib/thanks-graph";
import { Breaks } from "@/components/ui/Breaks";
import styles from "./thanks.module.css";

const SHOWN = 6;
const long = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** Which squares and which colour belong to a name. Always eight of the fifteen squares, so no picture is empty or solid. */
function pattern(name: string): { cells: number[]; tone: number } {
  let h = 2166136261;
  const next = (n: number) => (h = Math.imul((h ^ n) ^ ((h ^ n) >>> 15), 2246822519) >>> 0);
  for (const c of name) next(c.codePointAt(0) ?? 0);
  const tone = next(1) % 4;
  return { tone, cells: Array.from({ length: 15 }, (_, i) => ({ i, at: next(i) })).sort((x, y) => x.at - y.at).slice(0, 8).map((c) => c.i) };
}

/** A small symmetric picture made from the name, so the same name always has the same one. */
function Identicon({ name }: { name: string }) {
  const { cells, tone } = pattern(name);
  return (
    <svg className={styles.face} data-tone={tone} viewBox="-1 -1 7 7" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      {cells.flatMap((i) => { const y = Math.floor(i / 3), x = i % 3; return [x, 4 - x].map((cx, side) => (side && cx === x ? null : <rect key={`${cx} ${y}`} x={cx} y={y} width="1" height="1" />)); })}
    </svg>
  );
}

/** A year of thanks, one square a day, and below it who was thanked, month by month. */
export function ThanksGraph({ thanks }: { thanks: Thanks[] }) {
  const [today] = useState(() => new Date());
  const offered = useMemo(() => periods(thanks), [thanks]);
  const [chosen, setChosen] = useState<Period | null>(null);
  // Open on a period that has names in it, if there is one.
  const period = chosen ?? offered.find((p) => within(thanks, p, today).length > 0) ?? "recent";
  const days = useMemo(() => graphDays(thanks, period, today), [thanks, period, today]);
  const list = useMemo(() => within(thanks, period, today), [thanks, period, today]);
  const [picked, setPicked] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);

  // On narrow screens the year does not fit: start at the newest name.
  useEffect(() => {
    const box = scroller.current;
    const newest = box?.querySelector<HTMLElement>("[data-newest]");
    if (box) box.scrollLeft = newest ? newest.offsetLeft - box.clientWidth * 0.7 : box.scrollWidth;
  }, [period, days]);

  const count = `${list.length} ${list.length === 1 ? "acknowledgment" : "acknowledgments"} ${period === "recent" ? "in the last 12 months" : `in ${period}`}`;
  const newest = days.findLast((d) => d.level > 0)?.key;
  const day = days.find((d) => d.key === picked);
  const point = (e: PointerEvent) => { const key = (e.target as HTMLElement).dataset.day; if (key) setPicked(key); };
  const months: Array<[string, Thanks[]]> = [];
  for (const t of all ? list : list.slice(0, SHOWN)) {
    const month = new Date(t.acknowledgedAt).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    const last = months[months.length - 1];
    if (last?.[0] === month) last[1].push(t); else months.push([month, [t]]);
  }

  return (
    <div className={styles.graph}>
      <div className={styles.bar}>
        <h3>{count}</h3>
        {thanks.length > within(thanks, "recent", today).length && (
          <div className={styles.years} role="group" aria-label="Period">
            {offered.map((p) => <button key={p} type="button" aria-pressed={p === period} onClick={() => { setChosen(p); setPicked(null); setAll(false); }}>{p === "recent" ? "12 months" : p}</button>)}
          </div>
        )}
      </div>
      <div className={styles.box}>
        <div ref={scroller} className={styles.scroll} role="group" aria-label="Calendar of acknowledgments" tabIndex={0}>
          <div className={styles.grid} role="img" aria-label={`${count}. The names are listed below.`} style={{ "--weeks": days[days.length - 1].week + 1 } as CSSProperties} onPointerOver={point} onPointerDown={point}>
            {graphMonths(days).map((m) => <span key={m.week} className={styles.month} style={{ gridColumn: `${m.week + 2} / span 3` }}>{m.date.toLocaleDateString("en-GB", { month: "short" })}</span>)}
            <span className={styles.weekdays}>{["Mon", "Wed", "Fri"].map((d, i) => <span key={d} style={{ gridRow: i * 2 + 3 }}>{d}</span>)}</span>
            {days.map((d) => <i key={d.key} data-day={d.key} data-level={d.level} data-newest={d.key === newest ? "" : undefined} data-picked={d.key === picked ? "" : undefined} style={{ gridColumn: d.week + 2, gridRow: d.weekday + 2 }} />)}
          </div>
        </div>
        <div className={styles.legend}>
          <p>{day ? <><strong>{long(day.date)}:</strong> {day.names.length ? day.names.join(", ") : "nobody was thanked"}</> : "Point at or tap a square to see its day."}</p>
          <span><small>Less</small>{[0, 1, 2, 3, 4].map((l) => <i key={l} data-level={l} />)}<small>More</small></span>
        </div>
      </div>
      {months.length > 0 && (
        <ol className={styles.activity}>
          {months.map(([month, people]) => (
            <li key={month}>
              <h4>{month}</h4>
              <ul>{people.map((t, i) => <li key={`${t.name} ${t.acknowledgedAt} ${i}`}><Identicon name={t.name} /><p><strong><Breaks text={t.name} /></strong><span>helped fix a problem</span></p><time dateTime={t.acknowledgedAt}>{new Date(t.acknowledgedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</time></li>)}</ul>
            </li>
          ))}
        </ol>
      )}
      {list.length > SHOWN && <button type="button" className={styles.more} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${list.length}`}</button>}
    </div>
  );
}
