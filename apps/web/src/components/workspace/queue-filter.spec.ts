import { describe, expect, it } from "vitest";
import { readRoute, routeHref } from "../../app/workspace/workspace-helpers";
import { countQueue, filterForFocus, filterQueue, NO_FILTER, sortQueue, type QueueFilter } from "./queue-filter";
import type { ReportItem } from "./types";

const NOW = new Date("2026-12-22T12:00:00Z");
const report = (over: Partial<ReportItem>): ReportItem => ({ id: "MER-1", uuid: over.id ?? "u", programSlug: "core", programName: "Core", title: "SEALED", reporter: "Researcher", cvss: null, state: "NEW", assignedDefender: "Unassigned", createdAt: "2026-12-20T10:00:00Z", ...over }) as ReportItem;
const REPORTS = [
  report({ id: "MER-2", cvss: 9.8, state: "ACCEPTED", slaRemediationDue: "2026-12-22T05:00:00Z", assignedDefender: "Dana", targetAsset: "https://app.example/invoices" }),
  report({ id: "MER-10", cvss: 7, state: "RETEST_PENDING", retestTimeoutDue: "2026-12-30T00:00:00Z", programSlug: "mobile", createdAt: "2026-12-01T10:00:00Z" }),
  report({ id: "MER-3", slaTriageDue: "2026-12-23T00:00:00Z", createdAt: "not a date" }),
  report({ id: "MER-4", cvss: 9.1, state: "VERIFIED_INTERNAL" }),
];
const ids = (f: Partial<QueueFilter>, titleOf: (r: ReportItem) => string | null = () => null) => filterQueue(REPORTS, { ...NO_FILTER, ...f }, titleOf, NOW).map((r) => r.id);

describe("filtering the queue", () => {
  it("combines each filter with the others and keeps closed reports apart", () => {
    expect(ids({})).toEqual(["MER-2", "MER-10", "MER-3"]);
    expect(ids({ show: "closed" })).toEqual(["MER-4"]);
    expect(ids({ severity: "severe" })).toEqual(["MER-2", "MER-10"]);
    expect(ids({ severity: "High" })).toEqual(["MER-10"]);
    expect(ids({ severity: "Unscored" })).toEqual(["MER-3"]);
    expect(ids({ assigned: "Unassigned", program: "mobile" })).toEqual(["MER-10"]);
    expect(ids({ lateOnly: true })).toEqual(["MER-2"]);
  });

  it("searches readable facts, and a title only once it is open", () => {
    expect(ids({ search: "invoices dana" })).toEqual(["MER-2"]);
    expect(ids({ search: "importer" })).toEqual([]);
    expect(ids({ search: "importer" }, (r) => (r.id === "MER-3" ? "SSRF in importer" : null))).toEqual(["MER-3"]);
    // The sealed text itself is never matched.
    expect(ids({ search: "sealed" })).toEqual([]);
  });

  it("does not call a paused deadline late", () => {
    const paused = [{ ...REPORTS[0], capacityDeadlinePaused: true }];
    expect(filterQueue(paused, { ...NO_FILTER, lateOnly: true }, () => null, NOW)).toEqual([]);
    expect(countQueue(paused, NOW).late).toBe(0);
  });
});

describe("sorting the queue", () => {
  const sorted = (key: "id" | "severity" | "submitted" | "deadline", down: boolean) => sortQueue(REPORTS.slice(0, 3), { key, down }, NOW).map((r) => r.id);
  it("sorts numbers inside ids, and puts missing values last both ways", () => {
    expect(sorted("id", false)).toEqual(["MER-2", "MER-3", "MER-10"]);
    expect(sorted("severity", true)).toEqual(["MER-2", "MER-10", "MER-3"]);
    expect(sorted("severity", false)).toEqual(["MER-10", "MER-2", "MER-3"]);
    expect(sorted("submitted", false).at(-1)).toBe("MER-3");
    expect(sorted("deadline", false)[0]).toBe("MER-2");
  });
});

describe("overview figures", () => {
  it("each figure opens the queue with exactly the reports it counted", () => {
    const n = countQueue(REPORTS, NOW);
    expect(n).toMatchObject({ open: 3, severe: 2, triage: 1, retest: 1, late: 1, team: 2, levels: { Critical: 1, High: 1, Medium: 0, Low: 0, Unscored: 1 } });
    for (const focus of ["severe", "triage", "retest", "late"] as const) {
      expect(readRoute(routeHref({ focus }).split("?")[1])).toMatchObject({ view: "reports", focus });
      expect(filterQueue(REPORTS, filterForFocus(focus), () => null, NOW)).toHaveLength(n[focus]);
    }
    expect(readRoute("?focus=nonsense").focus).toBeUndefined();
    expect(readRoute("?view=cvss-calculator").view).toBe("cvss");
  });
});
