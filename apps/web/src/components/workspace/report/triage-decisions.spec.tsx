import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import type { ReportItem } from "../types";
import { canonicalCandidates, queueStatusForState, triageActionsFor } from "./triage-actions";
import { formatDuration, runningClocks } from "@/lib/report-deadlines";

const encryptReportNote = vi.fn();
const transitionServerReportState = vi.fn();
const verifyStepUp = vi.fn();

vi.mock("@/lib/report-crypto", () => ({ encryptReportNote: (...a: unknown[]) => encryptReportNote(...a) }));
vi.mock("../storage", () => ({ transitionServerReportState: (...a: unknown[]) => transitionServerReportState(...a) }));
vi.mock("@/lib/api-client", async (orig) => ({
  ...(await orig<typeof import("@/lib/api-client")>()),
  verifyStepUp: (...a: unknown[]) => verifyStepUp(...a),
}));

const { ReportTriagePanel } = await import("./ReportTriagePanel");
const { ReportCvssRescore } = await import("./ReportCvssRescore");

const NOW = new Date("2026-12-21T12:00:00.000Z");

function report(over: Partial<ReportItem> = {}): ReportItem {
  return {
    id: "COR-01", uuid: "11111111-1111-4111-8111-111111111111", stateVersion: 3, programSlug: "core", title: "t", summary: "s",
    reporter: "r", severity: "High", cvss: 7.5, status: "Under review", state: "TRIAGING", environment: null, version: null,
    assignedDefender: "a", createdAt: "", updatedAt: "", ...over,
  };
}

describe("triage rules mirror the server lifecycle", () => {
  it("offers only the decisions the state machine allows, with owner-only ones gated", () => {
    expect(triageActionsFor(report({ state: "NEW" }), false).map((a) => a.id)).toEqual(["START_TRIAGE", "REJECT_SPAM"]);
    expect(triageActionsFor(report(), false).map((a) => a.id)).not.toContain("RISK_ACCEPT");
    expect(triageActionsFor(report(), true).map((a) => a.id)).toContain("RISK_ACCEPT");
    expect(triageActionsFor(report({ state: "ACCEPTED" }), false)).toEqual([]);
    expect(triageActionsFor(report({ state: "WITHDRAWN" }), true)).toEqual([]);
    expect(triageActionsFor(report({ state: "REJECTED_SPAM" }), false)).toEqual([]);
    const spamReopen = triageActionsFor(report({ state: "REJECTED_SPAM" }), true)[0];
    expect(spamReopen).toMatchObject({ id: "REOPEN", needsStepUp: true, note: { audience: "internal", required: true } });
    expect(triageActionsFor(report({ state: "DUPLICATE" }), false)[0]).toMatchObject({ id: "REOPEN", needsStepUp: false });
  });

  it("offers timeout closures only after the window has elapsed and never while paused", () => {
    const past = "2026-12-01T00:00:00.000Z";
    const future = "2027-01-30T00:00:00.000Z";
    expect(triageActionsFor(report({ state: "NEED_MORE_INFO", infoTimeoutDue: future }), false, NOW)).toEqual([]);
    expect(triageActionsFor(report({ state: "NEED_MORE_INFO", infoTimeoutDue: past }), false, NOW)[0].id).toBe("CLOSE_INCOMPLETE");
    expect(triageActionsFor(report({ state: "NEED_MORE_INFO", infoTimeoutDue: past, capacityDeadlinePaused: true }), false, NOW)).toEqual([]);
    expect(triageActionsFor(report({ state: "RETEST_PENDING", retestTimeoutDue: past }), false, NOW)[0]).toMatchObject({
      id: "CLOSE_UNVERIFIED",
      note: { field: "auditJustificationCiphertext", required: true },
    });
  });

  it("never offers a duplicate, withdrawn or the report itself as the original", () => {
    const current = report();
    const all = [current, report({ uuid: "a", state: "DUPLICATE" }), report({ uuid: "b", state: "WITHDRAWN" }), report({ uuid: "c", state: "ACCEPTED" })];
    expect(canonicalCandidates(all, current).map((r) => r.uuid)).toEqual(["c"]);
  });

  it("maps states to queue labels like the server", () => {
    expect(queueStatusForState("ACCEPTED")).toBe("Triaged");
    expect(queueStatusForState("FIX_PROPOSED")).toBe("Retest pending");
    expect(queueStatusForState("VERIFIED_INTERNAL")).toBe("Resolved");
    expect(queueStatusForState("DUPLICATE")).toBe("Under review");
  });
});

describe("SLA clocks (FR-5.4, FR-7.5)", () => {
  it("shows only the clocks running in the current state", () => {
    const r = report({ slaTriageDue: "2026-12-22T14:00:00.000Z", slaRemediationDue: "2027-01-20T00:00:00.000Z" });
    expect(runningClocks(r, NOW).map((c) => c.kind)).toEqual(["triage"]);
    expect(runningClocks({ ...r, state: "ACCEPTED" }, NOW).map((c) => c.kind)).toEqual(["fix"]);
    expect(runningClocks({ ...r, state: "VERIFIED_INTERNAL" }, NOW)).toEqual([]);
  });

  it("formats remaining and overdue time", () => {
    const [triage] = runningClocks(report({ slaTriageDue: "2026-12-22T14:00:00.000Z" }), NOW);
    expect(triage).toMatchObject({ overdue: false, dueSoon: false, text: "Triage due in 1d 2h" });
    const [late] = runningClocks(report({ slaTriageDue: "2026-12-21T09:30:00.000Z" }), NOW);
    expect(late).toMatchObject({ overdue: true, text: "Triage overdue by 2h 30m" });
    expect(formatDuration(5 * 60_000)).toBe("5m");
  });
});

describe("ReportTriagePanel", () => {
  beforeEach(() => {
    encryptReportNote.mockResolvedValue({ armored: "-----BEGIN PGP MESSAGE-----enc", seipdv2BodySha256: "a".repeat(64), recipientSetVersion: 2 });
    transitionServerReportState.mockResolvedValue({ success: true, stateVersion: 4 });
    verifyStepUp.mockResolvedValue(undefined);
  });
  afterEach(() => vi.clearAllMocks());

  it("rejects as invalid with a reason encrypted for the researcher", async () => {
    const onTransitioned = vi.fn();
    renderWithMantine(<ReportTriagePanel report={report()} reports={[report()]} organizationId="org-1" isOwner={false} onTransitioned={onTransitioned} />);
    fireEvent.click(screen.getByRole("button", { name: "Reject as invalid" }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm: reject as invalid/i }));
    expect(await screen.findByText("Choose why the report is invalid.")).toBeTruthy();
    expect(transitionServerReportState).not.toHaveBeenCalled();

    const reasonInput = screen.getByRole("combobox", { name: /^Reason/i });
    fireEvent.focus(reasonInput);
    fireEvent.click(reasonInput);
    fireEvent.click(await screen.findByRole("option", { name: "Out of scope", hidden: true }));
    fireEvent.change(screen.getByLabelText(/Reason for the researcher/i), { target: { value: "staging.acme.com is not listed in scope" } });
    fireEvent.click(screen.getByRole("button", { name: /Confirm: reject as invalid/i }));

    await waitFor(() => expect(onTransitioned).toHaveBeenCalledWith({ reportUuid: report().uuid, toState: "REJECTED_INVALID", stateVersion: 4 }));
    expect(encryptReportNote).toHaveBeenCalledWith(expect.objectContaining({ audience: "researcher", organizationId: "org-1", reportId: report().uuid }));
    expect(transitionServerReportState).toHaveBeenCalledWith(report().uuid, "REJECTED_INVALID", {
      rejectionCode: "OUT_OF_SCOPE",
      rejectionReasonCiphertext: "-----BEGIN PGP MESSAGE-----enc",
    });
  });

  it("stops saying what was recorded once the report has moved on", async () => {
    const at = (state: string) => <ReportTriagePanel report={{ ...report(), state } as ReturnType<typeof report>} reports={[]} organizationId="org-1" isOwner={false} onTransitioned={vi.fn()} />;
    const { rerender } = renderWithMantine(at("NEW"));
    fireEvent.click(screen.getByRole("button", { name: /Start triage|Start reading/ }));
    const confirm = screen.queryByRole("button", { name: /^Confirm/ });
    if (confirm) fireEvent.click(confirm);
    expect(await screen.findByText("Recorded: Being read.")).toBeTruthy();
    rerender(at("TRIAGING"));
    expect(screen.getByText("Recorded: Being read.")).toBeTruthy();
    rerender(at("ACCEPTED"));
    expect(screen.queryByText(/^Recorded:/)).toBeNull();
  });

  it("accepts risk only with an internal rationale, a future review date and a step-up code", async () => {
    renderWithMantine(<ReportTriagePanel report={report()} reports={[report()]} organizationId="org-1" isOwner onTransitioned={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Accept the risk" }));
    fireEvent.change(screen.getByLabelText(/Risk rationale/i), { target: { value: "Legacy host, retiring in Q1" } });
    fireEvent.change(screen.getByLabelText(/Review again on/i), { target: { value: "2099-01-15" } });
    fireEvent.click(screen.getByRole("button", { name: /Confirm: accept the risk/i }));
    expect(await screen.findByText(/6-digit code/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Authenticator code/i), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /Confirm: accept the risk/i }));
    await waitFor(() => expect(transitionServerReportState).toHaveBeenCalled());
    expect(verifyStepUp).toHaveBeenCalledWith("123456");
    expect(encryptReportNote).toHaveBeenCalledWith(expect.objectContaining({ audience: "internal" }));
    expect(transitionServerReportState.mock.calls[0][2]).toMatchObject({
      riskRationaleCiphertext: "-----BEGIN PGP MESSAGE-----enc",
      riskReviewDate: "2099-01-15T00:00:00.000Z",
    });
  });

  it("links a duplicate to an original chosen from the organization's other reports", async () => {
    const original = report({ id: "COR-00", uuid: "22222222-2222-4222-8222-222222222222", state: "ACCEPTED" });
    renderWithMantine(<ReportTriagePanel report={report()} reports={[report(), original]} organizationId="org-1" isOwner={false} onTransitioned={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Mark as duplicate" }));
    fireEvent.click(screen.getByRole("combobox", { name: /Original report/i }));
    fireEvent.click(await screen.findByRole("option", { name: /COR-00/ }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm: mark as duplicate/i }));
    await waitFor(() => expect(transitionServerReportState).toHaveBeenCalledWith(report().uuid, "DUPLICATE", { duplicateOfReportId: original.uuid }));
    expect(encryptReportNote).not.toHaveBeenCalled();
  });

  it("shows the server's refusal and keeps the report unchanged", async () => {
    transitionServerReportState.mockRejectedValueOnce(new Error("Report stateVersion mismatch: expected 3, current is 4."));
    const onTransitioned = vi.fn();
    renderWithMantine(<ReportTriagePanel report={report()} reports={[report()]} organizationId="org-1" isOwner={false} onTransitioned={onTransitioned} />);
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm: accept/i }));
    expect(await screen.findByText(/stateVersion mismatch/)).toBeTruthy();
    expect(onTransitioned).not.toHaveBeenCalled();
  });
});

describe("ReportCvssRescore (FR-4.4)", () => {
  beforeEach(() => {
    encryptReportNote.mockResolvedValue({ armored: "-----BEGIN PGP MESSAGE-----exp", seipdv2BodySha256: "b".repeat(64), recipientSetVersion: 2 });
  });
  afterEach(() => vi.restoreAllMocks());

  it("posts the vector with an encrypted explanation and reports the server's recalculated score", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ vector: "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:N/A:N", baseScore: 5.9, severity: "MEDIUM" }), { status: 200 }),
    );
    const onRescored = vi.fn();
    const r = report({ cvssVector: "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:N/A:N" });
    renderWithMantine(<ReportCvssRescore report={r} organizationId="org-1" onRescored={onRescored} />);
    fireEvent.click(screen.getByRole("button", { name: "Save score" }));
    expect(await screen.findByText(/Explain the score/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/Explanation for the researcher/i), { target: { value: "Exploit needs a race window." } });
    fireEvent.click(screen.getByRole("button", { name: "Save score" }));
    await waitFor(() => expect(onRescored).toHaveBeenCalledWith(expect.objectContaining({ baseScore: 5.9, severity: "MEDIUM" })));
    expect(fetchSpy.mock.calls[0][0]).toBe(`/api/v1/reports/${r.uuid}/cvss`);
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({
      vector: "CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:N/A:N",
      explanationCiphertext: "-----BEGIN PGP MESSAGE-----exp",
      seipdv2BodySha256: "b".repeat(64),
    });
  });
});
