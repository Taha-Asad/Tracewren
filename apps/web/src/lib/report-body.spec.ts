import { describe, expect, it } from "vitest";
import { readableReportBody } from "./report-body";

describe("readableReportBody", () => {
  it("shows the summary and who sent it, not raw JSON", () => {
    expect(readableReportBody(JSON.stringify({ summary: "1. Do **this**", reporterHandle: "kestrel", reporterContact: null }))).toBe("1. Do **this**\n\nReported by kestrel");
  });
  it("leaves Markdown, unknown JSON and broken JSON as they are", () => {
    for (const text of ["# Steps", '{"other":1}', "{ not json"]) expect(readableReportBody(text)).toBe(text);
  });
});
