"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { graphDays, graphMonths, periods, within, type Period, type Thanks } from "@/lib/thanks-graph";
import styles from "./thanks.module.css";

const long = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** A year of thanks, one square a day. */
export function ThanksGraph({ thanks }: { thanks: Thanks[] }) {
  const [today] = useState(() => new Date());
  const offered = useMemo(() => periods(thanks), [thanks]);
  const [chosen, setChosen] = useState<Period | null>(null);
  // Open on a period that has names in it, if there is one.
  const period = chosen ?? offered.find((p) => within(thanks, p, today).length > 0) ?? "recent";
  const days = useMemo(() => graphDays(thanks, period, today), [thanks, period, today]);
  const list = useMemo(() => within(thanks, period, today), [thanks, period, today]);
  const [picked, setPicked] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // On narrow screens the year does not fit: start at the newest name.
  useEffect(() => {
    const box = scroller.current;
    const newest = box?.querySelector<HTMLElement>("[data-newest]");
    if (box) box.scrollLeft = newest ? newest.offsetLeft - box.clientWidth * 0.7 : box.scrollWidth;
  }, [period, days]);

  const about = `${list.length === 1 ? "acknowledgment" : "acknowledgments"} ${period === "recent" ? "in the last 12 months" : `in ${period}`}`;
  const count = `${list.length} ${about}`;
  const newest = days.findLast((d) => d.level > 0)?.key;
  const day = days.find((d) => d.key === picked);
  const point = (e: PointerEvent) => { const key = (e.target as HTMLElement).dataset.day; if (key) setPicked(key); };

  return (
    <div className={styles.graph}>
      <div className={styles.bar}>
        <h3><b>{list.length}</b> <span>{about}</span></h3>
        {thanks.length > within(thanks, "recent", today).length && (
          <div className={styles.years} role="group" aria-label="Period">
            {offered.map((p) => <button key={p} type="button" aria-pressed={p === period} onClick={() => { setChosen(p); setPicked(null); }}>{p === "recent" ? "12 months" : p}</button>)}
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
    </div>
  );
}
