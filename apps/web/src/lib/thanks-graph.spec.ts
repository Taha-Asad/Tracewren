import { describe, expect, it } from "vitest";
import { graphDays, graphMonths, periods, within } from "./thanks-graph";

const today = new Date(2026, 11, 26);
const on = (name: string, y: number, m: number, d: number) => ({ name, acknowledgedAt: new Date(y, m - 1, d, 12).toISOString() });

describe("thanks graph", () => {
  it("covers 53 weeks up to today, starting on a Sunday", () => {
    const days = graphDays([], "recent", today);
    expect(days[0].weekday).toBe(0);
    expect(days[days.length - 1]).toMatchObject({ key: "2026-12-26", week: 52, level: 0 });
    expect(new Set(days.map((d) => d.key)).size).toBe(days.length);
  });

  it("covers a leap year day by day", () => {
    const days = graphDays([], 2024, today);
    expect(days).toHaveLength(366);
    expect(days[0]).toMatchObject({ week: 0, weekday: 1 });
    expect(days[365].key).toBe("2024-12-31");
  });

  it("colours days relative to the busiest one, and a single name fully", () => {
    const one = graphDays([on("a", 2026, 12, 18)], "recent", today).find((d) => d.key === "2026-12-18");
    expect(one).toMatchObject({ names: ["a"], level: 4 });
    const many = graphDays([on("a", 2026, 12, 18), on("b", 2026, 12, 20), on("c", 2026, 12, 20), on("d", 2026, 12, 20), on("e", 2026, 12, 20)], "recent", today);
    expect(many.find((d) => d.key === "2026-12-18")?.level).toBe(1);
    expect(many.find((d) => d.key === "2026-12-20")?.level).toBe(4);
  });

  it("keeps to the period, newest first, and skips unreadable dates", () => {
    const all = [on("old", 2024, 3, 1), on("a", 2026, 2, 1), on("b", 2026, 12, 26), { name: "broken", acknowledgedAt: "?" }];
    expect(within(all, "recent", today).map((t) => t.name)).toEqual(["b", "a"]);
    expect(within(all, 2024, today).map((t) => t.name)).toEqual(["old"]);
    expect(periods(all)).toEqual(["recent", 2026, 2024]);
  });

  it("writes month names far enough apart", () => {
    for (const period of ["recent", 2023, 2024, 2025] as const) {
      const weeks = graphMonths(graphDays([], period, today)).map((m) => m.week);
      expect(weeks.length).toBeGreaterThanOrEqual(11);
      weeks.slice(1).forEach((w, i) => expect(w - weeks[i]).toBeGreaterThanOrEqual(3));
    }
  });
});
