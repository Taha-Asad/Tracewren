export interface Thanks { name: string; acknowledgedAt: string }
export interface GraphDay { key: string; date: Date; /** 0-based week and weekday, Sunday first. */ week: number; weekday: number; names: string[]; /** 0 is empty, 4 the busiest. */ level: number }
/** "recent" is the last 12 months; otherwise one calendar year. */
export type Period = "recent" | number;

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

function bounds(period: Period, today: Date): [Date, Date] {
  if (period !== "recent") return [new Date(period, 0, 1), new Date(period, 11, 31)];
  const y = today.getFullYear(), m = today.getMonth(), d = today.getDate();
  // Whole weeks: 52 before this one, from their Sunday.
  return [new Date(y, m, d - today.getDay() - 52 * 7), new Date(y, m, d)];
}

/** The thanks that fall in the period, newest first. Entries without a readable date are left out. */
export function within(thanks: Thanks[], period: Period, today: Date): Thanks[] {
  const [from, to] = bounds(period, today);
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate() + 1).getTime();
  return thanks
    .filter((t) => { const at = Date.parse(t.acknowledgedAt); return at >= from.getTime() && at < end; })
    .sort((a, b) => Date.parse(b.acknowledgedAt) - Date.parse(a.acknowledgedAt));
}

/** One entry for every day of the period, in order. The colour is relative to the busiest day, so a single name still stands out. */
export function graphDays(thanks: Thanks[], period: Period, today: Date): GraphDay[] {
  const [from, to] = bounds(period, today);
  const names = new Map<string, string[]>();
  for (const t of within(thanks, period, today)) { const key = dayKey(new Date(t.acknowledgedAt)); names.set(key, [...(names.get(key) ?? []), t.name]); }
  const most = Math.max(1, ...[...names.values()].map((n) => n.length));
  const days: GraphDay[] = [];
  for (let i = 0; ; i++) {
    const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    if (date > to) return days;
    const key = dayKey(date), on = names.get(key) ?? [];
    days.push({ key, date, week: Math.floor((i + from.getDay()) / 7), weekday: date.getDay(), names: on, level: Math.ceil((on.length / most) * 4) });
  }
}

/** Where to write the month names: at the first full week of a month, never closer than three weeks to the one before. */
export function graphMonths(days: GraphDay[]): Array<{ week: number; date: Date }> {
  const months: Array<{ week: number; date: Date }> = [];
  const last = days[days.length - 1]?.week ?? 0;
  let month = -1;
  for (const { week, weekday, date } of days) {
    if ((weekday !== 0 && week !== 0) || date.getMonth() === month) continue;
    month = date.getMonth();
    const before = months[months.length - 1];
    if (before && week - before.week < 3) months.pop();
    if (week <= last - 2) months.push({ week, date });
  }
  return months;
}

/** The periods worth offering: the last 12 months, then every year somebody was thanked in. */
export function periods(thanks: Thanks[]): Period[] {
  const years = new Set(thanks.map((t) => new Date(t.acknowledgedAt).getFullYear()).filter((y) => !Number.isNaN(y)));
  return ["recent", ...[...years].sort((a, b) => b - a)];
}
