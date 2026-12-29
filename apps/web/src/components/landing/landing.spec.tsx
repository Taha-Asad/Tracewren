import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { frameShot, inkAt, shotAt } from "./comic/camera";
import { ComicStrip } from "./comic/ComicStrip";
import { CheckIt } from "./Checks";
import { HowBad } from "./HowBad";
import { SealedReport } from "./Sealed";
import { Voices } from "./Voices";

describe("comic camera", () => {
  const view = { x: 40, y: 80, w: 1000, h: 600 };
  it("centres a panel and never cuts it off", () => {
    const box = { x: 1268, y: 708, w: 900, h: 680 };
    const s = frameShot(box, view);
    const left = box.x * s.s + s.x, top = box.y * s.s + s.y;
    expect(left + (box.w * s.s) / 2).toBeCloseTo(540);
    expect(top + (box.h * s.s) / 2).toBeCloseTo(380);
    expect(box.h * s.s).toBeLessThanOrEqual(600.001);
  });
  it("rests on every panel and stops at the last shot", () => {
    const shots = [{ x: 0, y: 0, s: 1 }, { x: -100, y: 0, s: 1 }, { x: 0, y: 0, s: 0.4 }];
    expect(shotAt(shots, 0.2)).toEqual(shots[0]);
    expect(shotAt(shots, 0.8)).toEqual(shots[1]);
    expect(shotAt(shots, 0.5).x).toBeCloseTo(-50);
    expect(shotAt(shots, 9)).toEqual(shots[2]);
    expect(shotAt(shots, -1)).toEqual(shots[0]);
  });
  it("has a panel finished by the time the camera rests on it", () => {
    expect(inkAt(3, 3)).toBe(1);
    expect(inkAt(3, 2)).toBe(0);
  });
});

describe("landing page", () => {
  it("tells the whole story in text, in order", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
    renderWithMantine(<ComicStrip />);
    const panels = within(screen.getAllByRole("list")[0]).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(panels).toEqual(["Somebody finds a hole.", "The lid goes on first.", "We carry it. We can’t open it.", "Your key opens it.", "The first fix doesn’t hold.", "The second one does."]);
    vi.unstubAllGlobals();
  });
  it("scores the answers with the real calculator and its deadlines", () => {
    renderWithMantine(<HowBad />);
    expect(screen.getByText("8.1")).toBeTruthy();
    expect(screen.getByText(/First reply in 72 hours, fix in 30 days/)).toBeTruthy();
    const pick = (group: string, label: string) => fireEvent.click(within(screen.getByRole("group", { name: group })).getByRole("radio", { name: label }));
    pick("Can they read private data?", "None");
    pick("Can they change data?", "None");
    expect(screen.getByText("0.0")).toBeTruthy();
    expect(screen.getByText(/nothing to score/)).toBeTruthy();
  });
  it("moves the bug to the score on the ruler", () => {
    const { container } = renderWithMantine(<HowBad />);
    expect(container.querySelector<HTMLElement>("[style*='--score']")?.style.getPropertyValue("--score")).toBe("8.1");
  });
  it("catches a swapped key group", () => {
    renderWithMantine(<CheckIt />);
    fireEvent.click(screen.getByRole("button", { name: "Swap one group" }));
    expect(screen.getByText("One group is different. Do not send.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Put it back" }));
    expect(screen.getByText("All 16 match. Safe to send.")).toBeTruthy();
  });
  it("breaks the changed entry and every later one, and no earlier one", () => {
    renderWithMantine(<CheckIt />);
    fireEvent.click(screen.getByRole("button", { name: /Retest failed/ }));
    expect(screen.getByText("The codes break from entry 2 on.")).toBeTruthy();
    expect(screen.getByText("5d02 8e71")).toBeTruthy();
    for (const code of ["a19c 40b7", "b7e4 1c08", "03fa d215"]) expect(screen.queryByText(code)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Retest passed/ }));
    expect(screen.getByText("All four codes follow on.")).toBeTruthy();
  });
  it("shows the report to the team, and stays shut on our side however often it is tried", () => {
    renderWithMantine(<SealedReport />);
    expect(within(screen.getByRole("article", { name: "What your team reads" })).getByText(/someone else’s file/)).toBeTruthy();
    const ours = screen.getByRole("article", { name: "What we store" });
    fireEvent.click(within(ours).getByRole("button", { name: "Try to open it" }));
    expect(within(ours).getByText("It stays shut. Only your team has the key.")).toBeTruthy();
    expect(within(ours).queryByText(/someone else’s file/)).toBeNull();
  });
  it("says that the quotes are examples", () => {
    renderWithMantine(<Voices />);
    expect(screen.getByText(/written by us.*not from real customers/)).toBeTruthy();
  });
});
