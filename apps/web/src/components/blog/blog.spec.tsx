import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { articleOf, ARTICLES, minutes, SOURCES } from "./articles";
import { ArticleCards } from "./Cards";

describe("blog", () => {
  it("gives every article its own address, a source and a reading time", () => {
    expect(new Set(ARTICLES.map((a) => a.slug)).size).toBe(ARTICLES.length);
    for (const a of ARTICLES) {
      expect(articleOf(a.slug)).toBe(a);
      expect(a.sources.length).toBeGreaterThan(0);
      expect(minutes(a)).toBeGreaterThan(0);
    }
    expect(articleOf("nope")).toBeUndefined();
  });
  it("links only to https sources", () => { for (const s of Object.values(SOURCES)) expect(s.href).toMatch(/^https:/); });
  it("lists every article as a link", () => {
    renderWithMantine(<ArticleCards />);
    for (const a of ARTICLES) expect(screen.getByRole("link", { name: a.title }).getAttribute("href")).toBe(`/blog/${a.slug}`);
  });
});
