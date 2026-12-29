import { describe, expect, it } from "vitest";
import { isClosed, problemKind, stateWords, trackOf } from "./report-words";

const ALL = ["NEW", "TRIAGING", "NEED_MORE_INFO", "ACCEPTED", "FIX_PROPOSED", "RETEST_PENDING", "VERIFIED_RESEARCHER", "VERIFIED_INTERNAL", "CLOSED_UNVERIFIED_TIMEOUT", "CLOSED_INCOMPLETE", "RISK_ACCEPTED", "REJECTED_INVALID", "REJECTED_SPAM", "DUPLICATE", "WITHDRAWN"];

describe("report words", () => {
  it("names all fifteen states and never shows a closed report as still moving", () => {
    for (const state of ALL) {
      expect(stateWords(state)).not.toBe("Unknown");
      expect(Boolean(trackOf(state).end)).toBe(isClosed(state));
    }
  });
  it("only calls a report verified when someone verified it", () => {
    expect(ALL.filter((s) => trackOf(s).end === "verified")).toEqual(["VERIFIED_RESEARCHER", "VERIFIED_INTERNAL"]);
  });
  it("turns a failed retest back to Fix", () => {
    expect(trackOf("ACCEPTED", 1)).toMatchObject({ at: 2, loops: 1 });
    expect(trackOf("ACCEPTED", 0).at).toBe(1);
  });
  it("reads both API labels and free-text labels", () => {
    expect(problemKind("INJECTION_VULNERABILITY")).toBe("Injection");
    expect(problemKind("SSRF_PROBE")).toBe("Ssrf probe");
    expect(problemKind(null)).toBe("Security problem");
  });
});
