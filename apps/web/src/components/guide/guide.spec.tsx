import { describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { targetsFor } from "@/lib/cvss";
import { GuideBook } from "./GuideBook";
import { PAGES } from "./pages";
import { stepFrom, visiblePages } from "./turning";

describe("field guide", () => {
  it("fills whole leaves, so no page faces a blank one", () => expect(PAGES.length % 2).toBe(0));
  it("walks through every page once in both layouts", () => {
    const total = PAGES.length + 2;
    for (const wide of [true, false]) {
      const seen: number[] = [];
      for (let at = 0, last = -1; at !== last; last = at, at = stepFrom(at, 1, wide, total)) seen.push(...visiblePages(at, wide, total));
      expect(seen).toEqual(Array.from({ length: total }, (_, i) => i));
    }
    expect(stepFrom(0, -1, true, total)).toBe(0);
    expect(stepFrom(1, -1, true, total)).toBe(0);
  });
  it("starts both parts on a left page", () => {
    for (const anchor of ["researchers", "teams"]) expect((PAGES.findIndex((p) => p.anchor === anchor) + 1) % 2).toBe(1);
  });
  it("gives the same deadlines as the calculator", () => {
    const points = PAGES.flatMap((p) => p.points ?? []).join(" ");
    for (const [name, score] of [["Critical", 9], ["High", 7]] as const) expect(points).toContain(`${name}: reply in ${targetsFor(score).reply}, fix in ${targetsFor(score).fix}.`);
  });
  it("opens, turns back and closes", () => {
    renderWithMantine(<GuideBook />);
    fireEvent.click(screen.getByRole("button", { name: "Open the book" }));
    expect(screen.getByRole("status").textContent).not.toBe("Front cover");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("status").textContent).toBe("Front cover");
  });
});
