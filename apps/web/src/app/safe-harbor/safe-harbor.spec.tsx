import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderWithMantine } from "@/test-utils";
import SafeHarborPage from "./page";

const file = readFileSync(join(process.cwd(), "src/content/disclose-io-safe-harbor.en-US.md"), "utf8");
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

describe("Standard safe harbor terms (BR-2.4, BYP-007)", () => {
  it("keeps the disclose.io file unchanged", () => {
    expect(createHash("sha256").update(file).digest("hex")).toBe("2a89bdb77a161f6ef026f72b04749b0d22643cc778d2adaee006accb028c432f");
  });

  it("shows exactly its words, in its order, and nothing else in that section", () => {
    renderWithMantine(<SafeHarborPage />);
    const shown = [...document.querySelectorAll("#terms > :is(h2, p, blockquote), #terms li")].map((el) => flat(el.textContent ?? ""));
    const words = file.replace(/<!--[\s\S]*?-->/, "").split("\n").map((line) => flat(line.replace(/^(## |- |> )/, ""))).filter(Boolean);
    expect(shown).toEqual(words);
    expect(flat(document.querySelector("#terms")?.textContent ?? "").replace(/ /g, "")).toBe(words.join("").replace(/ /g, ""));
  });
});
