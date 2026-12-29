import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { Navbar } from "./Navbar";

vi.mock("next/navigation", () => ({ usePathname: () => "/cvss", useRouter: () => ({ push: vi.fn() }) }));

describe("Navbar", () => {
  beforeEach(() => { vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false })); });

  it("opens the Learn panel, and closes it with Escape, handing focus back", () => {
    renderWithMantine(<Navbar />);
    const learn = screen.getByRole("button", { name: "Learn" }), panel = document.getElementById("learn-panel")!;
    expect(panel.hidden).toBe(true);
    fireEvent.click(learn);
    expect(panel.hidden).toBe(false);
    expect(panel.querySelector('[aria-current="page"]')?.getAttribute("href")).toBe("/cvss");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(learn);
  });

  it("closes the Learn panel when something outside it is pressed", () => {
    renderWithMantine(<Navbar />);
    fireEvent.click(screen.getByRole("button", { name: "Learn" }));
    fireEvent.pointerDown(document.body);
    expect(document.getElementById("learn-panel")!.hidden).toBe(true);
  });
});
