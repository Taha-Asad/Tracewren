import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Breaks } from "@/components/ui/Breaks";
import { CaseFolder } from "./CaseFolder";

const base = { id: "WSP-01", program: "WreckWright", title: "XSS in profile", standing: "Being read", track: { at: 1 }, notes: [] };

describe("the cover of a report", () => {
  it("says what it is, how bad it is and where it stands", () => {
    render(<CaseFolder {...base} score={8.1} suggested facts={[["System", "api.example.com"], ["Same as", null]]} dividers={<div role="tablist" />} />);
    const cover = within(screen.getByRole("banner"));
    expect(cover.getByRole("heading", { level: 1 }).textContent).toBe("XSS in profile");
    for (const words of ["WSP-01", "WreckWright", "8.1", "High", "Suggested", "Being read", "api.example.com"]) expect(cover.getByText(words)).toBeTruthy();
    expect(cover.queryByText("Same as")).toBeNull();
    expect(cover.getByRole("list", { name: "Now at Triage" })).toBeTruthy();
    expect(cover.getByRole("tablist")).toBeTruthy();
  });

  it("does not show a number nobody gave", () => {
    render(<CaseFolder {...base} score={null} facts={[]} />);
    expect(screen.getByText("Not scored yet")).toBeTruthy();
    expect(screen.queryByText("0.0")).toBeNull();
  });
});

describe("long addresses", () => {
  it("may only break after a separator and keep their exact text", () => {
    const { container } = render(<p><Breaks text="taha_a@api.example.com" /></p>);
    expect(container.textContent).toBe("taha_a@api.example.com");
    expect(container.innerHTML).toBe("<p>taha_<wbr>a@<wbr>api.<wbr>example.<wbr>com</p>");
  });
});
