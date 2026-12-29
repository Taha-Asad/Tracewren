import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { LegalPage } from "@/components/legal/LegalPage";
import { outlineMarkdown } from "@/lib/markdown-pipeline";

const answer = (body: unknown, status = 200) => vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => (String(url).includes("/public/legal/") ? new Response(JSON.stringify(body), { status }) : new Response("{}", { status: 404 })));

describe("Published documents", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the text word for word with a contents list, and does not repeat the title", async () => {
    answer({ version: "3", markdown: "# Terms of Use\n\nHello.\n\n## 1. Who *we* are\n\nWords.\n\n### Detail\n\n## 2. Leaving\n\n<script>x</script>Bye." });
    renderWithMantine(<LegalPage doc="terms" title="Terms of Use" />);
    const contents = await screen.findByRole("navigation", { name: "On this page" });
    expect(within(contents).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["1. Who we are", "#part-1"], ["2. Leaving", "#part-2"]]);
    expect(screen.getAllByRole("heading", { name: "Terms of Use" })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 2, name: "2. Leaving" })).toHaveAttribute("id", "part-2");
    expect(screen.getByRole("heading", { level: 3, name: "Detail" })).not.toHaveAttribute("id");
    expect(screen.getByText("Hello.")).toBeInTheDocument();
    expect(screen.getByText("Version 3")).toBeInTheDocument();
    expect(screen.queryByRole("note")).toBeNull();
    expect(document.querySelector("main script")).toBeNull();
  });

  it("shows a marked draft when nothing is published, and says when it could not be loaded", async () => {
    answer({}, 404);
    const view = renderWithMantine(<LegalPage doc="privacy" title="Privacy Policy" />);
    expect(await screen.findByRole("note")).toHaveTextContent(/This is a draft and not in effect.*Nobody is asked to accept it/);
    expect(screen.getByRole("heading", { level: 2, name: "9. Still to be decided" })).toBeInTheDocument();
    expect(screen.queryByText(/^Version/)).toBeNull();
    view.unmount();
    answer({}, 500);
    renderWithMantine(<LegalPage doc="privacy" title="Privacy Policy" />);
    expect(await screen.findByRole("heading", { name: "This page did not load." })).toBeInTheDocument();
  });

  it("copes with a text that has no headings", () => {
    expect(outlineMarkdown("Only words.", "Terms of Use").parts).toEqual([]);
    expect(outlineMarkdown("", "Terms of Use").tree.children).toEqual([]);
  });
});
