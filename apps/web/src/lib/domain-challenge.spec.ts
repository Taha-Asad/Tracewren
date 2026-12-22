import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { domainChallenge } from "./domain-challenge";

describe("domainChallenge", () => {
  it("equals the value the server compares with, whatever the case and spacing of the domain", async () => {
    const org = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";
    const expected = createHash("sha256").update(`bbt-dns-challenge:${org}:northstar.example`).digest("hex").slice(0, 32);
    expect(await domainChallenge(org, "  NorthStar.example ")).toEqual({ name: "_bbt-challenge.northstar.example", value: `bbt-verify=${expected}` });
  });
});
