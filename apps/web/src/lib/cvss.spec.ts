import { describe, expect, it } from "vitest";
import { baseScore, metricsFrom, targetsFor, vectorOf } from "./cvss";

const score = (v: string) => baseScore(metricsFrom(`CVSS:3.1/${v}`));

describe("CVSS 3.1 base score", () => {
  it.each([
    ["AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", 9.8],
    ["AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H", 10],
    ["AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N", 8.1],
    ["AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N", 7.5],
    ["AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N", 6.1],
    ["AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N", 5.4],
    ["AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N", 0],
  ])("%s is %s", (vector, expected) => expect(score(vector)).toBe(expected));

  it("round-trips a vector and falls back on bad values", () => {
    const v = "CVSS:3.1/AV:P/AC:H/PR:H/UI:R/S:C/C:L/I:N/A:L";
    expect(vectorOf(metricsFrom(v))).toBe(v);
    expect(vectorOf(metricsFrom("AV:Z/AC:H"))).toBe("CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:H");
  });
  it("uses the FR-5.4 targets at each boundary", () => {
    expect([9, 8.9, 6.9, 3.9].map((s) => targetsFor(s).fix)).toEqual(["14 days", "30 days", "90 days", "180 days"]);
  });
});
