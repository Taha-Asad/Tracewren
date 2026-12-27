"use client";

import { useRef, useState } from "react";
import { Tooltip } from "@mantine/core";
import { Breaks } from "@/components/ui/Breaks";
import type { Contributor } from "@/lib/contributors";
import { Identicon } from "./Identicon";
import styles from "./thanks.module.css";

const TOP = 5, SHOWN = 24, DATES = 3;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

const Face = ({ name }: { name: string }) => <span className={styles.face}><Identicon name={name} /></span>;

/** Who helped most. The number is the count of fixed reports they were thanked for, not a score. */
export function TopContributors({ people }: { people: Contributor[] }) {
  return (
    <div className={styles.top}>
      <h3>Top contributors</h3>
      <ol>
        {people.slice(0, TOP).map((p) => (
          <li key={p.name} data-place={p.place}>
            <span className={styles.place}><span className="u-sr">Place </span>{p.place}</span>
            <Face name={p.name} />
            <strong><Breaks text={p.name} /></strong>
            <span className={styles.fixes}>{p.dates.length} {p.dates.length === 1 ? "fix" : "fixes"}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** One picture with its name. The dates open when it is pointed at, reached with the keyboard, or tapped. */
function Person({ person }: { person: Contributor }) {
  const [open, setOpen] = useState(false);
  const wasOpen = useRef(false); // Before this tap. The tap itself focuses the button, which opens it.
  const more = person.dates.length - DATES;
  return (
    <Tooltip
      opened={open} withArrow multiline maw={260} classNames={{ tooltip: styles.tip }}
      label={<>Thanked on {person.dates.slice(0, DATES).map((d, i) => <span key={i}>{day(d)}</span>)}{more > 0 && <span>and {more} more {more === 1 ? "time" : "times"}</span>}</>}
    >
      <button type="button" className={styles.person} onPointerEnter={(e) => { if (e.pointerType === "mouse") setOpen(true); }} onPointerLeave={(e) => { if (e.pointerType === "mouse") setOpen(false); }} onPointerDown={(e) => { wasOpen.current = e.pointerType !== "mouse" && open; }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onClick={() => { setOpen(!wasOpen.current); wasOpen.current = false; }} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}>
        <Face name={person.name} />
        <span className={styles.name}><Breaks text={person.name} /></span>
      </button>
    </Tooltip>
  );
}

export function AllContributors({ people }: { people: Contributor[] }) {
  const [all, setAll] = useState(false);
  return (
    <div className={styles.everyone}>
      <h3>{people.length === 1 ? "The first contributor" : `All ${people.length} contributors`}</h3>
      <ul>{people.slice(0, all ? undefined : SHOWN).map((p) => <li key={p.name}><Person person={p} /></li>)}</ul>
      {people.length > SHOWN && <button type="button" className={styles.more} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${people.length}`}</button>}
    </div>
  );
}
