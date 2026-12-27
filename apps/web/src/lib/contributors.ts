import type { Thanks } from "./thanks-graph";

export interface Contributor { name: string; /** Newest first. */ dates: string[]; /** 1 for the most thanks. Equal numbers share a place. */ place: number }

/** Everybody who was thanked, once each, the most often thanked first. The name is all that is public, so equal names count as one person. */
export function contributors(thanks: Thanks[]): Contributor[] {
  const people = new Map<string, { name: string; dates: string[] }>();
  for (const t of [...thanks].sort((a, b) => Date.parse(b.acknowledgedAt) - Date.parse(a.acknowledgedAt))) {
    const key = t.name.trim().toLowerCase();
    const known = people.get(key);
    if (known) known.dates.push(t.acknowledgedAt); else people.set(key, { name: t.name.trim(), dates: [t.acknowledgedAt] });
  }
  const ranked = [...people.values()].sort((a, b) => b.dates.length - a.dates.length || Date.parse(b.dates[0]) - Date.parse(a.dates[0]));
  return ranked.map((p) => ({ ...p, place: 1 + ranked.findIndex((q) => q.dates.length === p.dates.length) }));
}
