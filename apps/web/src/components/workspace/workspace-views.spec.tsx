import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { CvssCalculatorWidget } from "./CvssCalculatorWidget";
import { KeySessionProvider } from "./key-session";
import { ConversationTab } from "./report/tabs/ConversationTab";
import { ReportTabs } from "./report/ReportTabs";
import type { DiscussionMessageItem, ReportItem } from "./types";
import type { WorkspaceData } from "./use-workspace";
import { OverviewView } from "./views/OverviewView";
import { QueueView } from "./views/QueueView";

const report = (n: number, over: Partial<ReportItem> = {}): ReportItem => ({ id: `MER-${n}`, uuid: `u-${n}`, programSlug: "core", programName: "Core", title: `Finding ${n}`, summary: "", reporter: "Researcher", cvss: 7.5, cvssAssessed: true, state: "ACCEPTED", assignedDefender: "Dana", createdAt: "2026-12-20T10:00:00Z", updatedAt: "2026-12-20T10:00:00Z", ...over }) as ReportItem;
const data = (reports: ReportItem[]) => ({ loaded: true, reports, reportsTotal: reports.length, reportsFailed: false, programs: [], people: [], refresh: vi.fn(), patchReport: vi.fn(), findReport: vi.fn() }) as unknown as WorkspaceData;
const show = (ui: React.ReactNode) => renderWithMantine(<KeySessionProvider>{ui}</KeySessionProvider>);

afterEach(() => vi.restoreAllMocks());

describe("reports queue", () => {
  it("shows a page at a time, and a filter goes back to the first page", () => {
    show(<QueueView data={data(Array.from({ length: 30 }, (_, i) => report(i + 1)))} onOpen={vi.fn()} />);
    const rows = () => screen.getAllByRole("link").length;
    expect(rows()).toBe(25);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(rows()).toBe(5);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "mer-30" } });
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["Finding 30"]);
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nothing like it" } });
    fireEvent.click(screen.getByRole("button", { name: "Show every report" }));
    expect(rows()).toBe(25);
  });

  it("says which way a column is sorted", () => {
    show(<QueueView data={data([report(1, { cvss: 5 }), report(2, { cvss: 9.5 })])} onOpen={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Severity" }));
    expect(screen.getByRole("columnheader", { name: "Severity" }).getAttribute("aria-sort")).toBe("descending");
    expect(screen.getAllByRole("link")[0].textContent).toBe("Finding 2");
  });
});

describe("overview", () => {
  it("counts real reports, opens the queue filtered, and says so when the activity fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 503 }));
    const onGo = vi.fn();
    show(<OverviewView orgId="o1" data={data([report(1), report(2, { state: "RETEST_PENDING" }), report(3, { state: "WITHDRAWN" })])} onOpen={vi.fn()} onGo={onGo} />);
    fireEvent.click(screen.getByRole("link", { name: /Waiting on retest\s*1/ }));
    expect(onGo).toHaveBeenCalledWith("/workspace?focus=retest");
    expect(screen.getByRole("link", { name: /Open reports\s*2/ })).toBeTruthy();
    expect(await screen.findByText("The activity could not be loaded")).toBeTruthy();
  });
});

describe("conversation (FR-5.2)", () => {
  const message = (id: string, lane: DiscussionMessageItem["lane"], content: string): DiscussionMessageItem => ({ id, reportId: "u-1", reportTitle: "", senderName: "Dana", senderRole: "", senderActorType: "DEFENDER", lane, content, createdAt: "2026-12-20T10:00:00Z", isEncrypted: true });
  it("never shows team notes beside researcher messages, and keeps a draft in its own lane", () => {
    show(<ConversationTab report={report(1)} messages={[message("a", "RESEARCHER_ORG", "to them"), message("b", "REVIEWER_INTERNAL", "only us")]} failed={false} organizationId="o1" canWrite onSent={vi.fn()} />);
    const open = within(screen.getByRole("region", { name: "The researcher can read this" }));
    expect(open.getByText("to them")).toBeTruthy();
    expect(screen.queryByText("only us")).toBeNull();
    fireEvent.change(screen.getByLabelText("Write to the researcher"), { target: { value: "draft for them" } });
    fireEvent.click(screen.getByRole("button", { name: "Team only" }));
    expect(screen.getByRole("region", { name: "Only your team can read this" })).toBeTruthy();
    expect(screen.queryByText("to them")).toBeNull();
    expect((screen.getByLabelText("Write to the team") as HTMLTextAreaElement).value).toBe("");
  });
});

describe("report tabs", () => {
  it("moves with the arrow keys and wraps around", () => {
    const onTab = vi.fn();
    show(<ReportTabs here="finding" onTab={onTab} />);
    const list = screen.getByRole("tablist");
    fireEvent.keyDown(list, { key: "ArrowLeft" });
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(onTab.mock.calls.map(([id]) => id)).toEqual(["activity", "conversation"]);
    expect(screen.getAllByRole("tab").map((t) => t.tabIndex)).toEqual([0, -1, -1, -1]);
  });
});

describe("CVSS calculator", () => {
  it("asks all eight metrics by their standard names and explains the score", async () => {
    const onVectorChange = vi.fn();
    show(<CvssCalculatorWidget initialVector="CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N" onVectorChange={onVectorChange} />);
    expect(screen.getAllByRole("group").filter((g) => g.tagName === "FIELDSET")).toHaveLength(8);
    expect(onVectorChange).toHaveBeenLastCalledWith("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N", 6.1);
    const parts = screen.getByRole("table", { name: "Parts of the base score", hidden: true });
    expect([...parts.querySelectorAll("td")].map((td) => td.textContent)).toEqual(["2.8", "2.7", "× 1.08", "6.1"]);
    fireEvent.click(screen.getByRole("radio", { name: /Unchanged/ }));
    await waitFor(() => expect(onVectorChange).toHaveBeenLastCalledWith("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:L/A:N", 5.4));
  });
});
