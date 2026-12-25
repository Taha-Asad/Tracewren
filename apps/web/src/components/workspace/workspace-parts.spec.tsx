import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { readRoute, routeHref } from "@/app/workspace/workspace-helpers";
import * as openpgp from "@/lib/openpgp-v6";
import { checkChain } from "./audit-api";
import { CommitList } from "./github/CommitList";
import { IDLE_LOCK_MS, KeySessionProvider, useKeySession, useSealed } from "./key-session";
import { nextStep, queueHeadline, splitQueue } from "./queue";
import { sealConfiguration } from "./report/FixDrawer";
import { sendReportMessage } from "./report/report-actions";
import { deadlinesFor } from "./shell/deadlines";
import type { ReportItem } from "./types";
import { HistoryView } from "./views/HistoryView";

const NOW = new Date("2026-12-22T12:00:00Z");
const report = (over: Partial<ReportItem>): ReportItem => ({ id: "MER-1", uuid: "u-1", programSlug: "core", title: "T", severity: "High", cvss: 7, state: "NEW", ...over }) as ReportItem;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const SEALED = "-----BEGIN PGP MESSAGE-----\nX\n-----END PGP MESSAGE-----";

afterEach(() => { vi.restoreAllMocks(); window.localStorage.clear(); });

describe("queue", () => {
  it("knows whose move it is, and hands it back when the researcher runs out of time", () => {
    expect(nextStep(report({ state: "ACCEPTED" }), NOW).mover).toBe("team");
    const waiting = { state: "RETEST_PENDING", retestTimeoutDue: "2026-12-23T00:00:00Z" };
    expect(nextStep(report(waiting), NOW).mover).toBe("researcher");
    const late = { ...waiting, retestTimeoutDue: "2026-12-21T00:00:00Z" };
    expect(nextStep(report(late), NOW).mover).toBe("team");
    // A paused clock never runs out
    expect(nextStep(report({ ...late, capacityDeadlinePaused: true }), NOW).mover).toBe("researcher");
    expect(nextStep(report({ state: "DUPLICATE" }), NOW).mover).toBe("nobody");
  });

  it("puts the nearest deadline first and keeps closed reports apart", () => {
    const { team, researcher, closed } = splitQueue([
      report({ id: "A", cvss: 9.9 }),
      report({ id: "B", slaTriageDue: "2026-12-24T00:00:00Z" }),
      report({ id: "C", slaTriageDue: "2026-12-22T13:00:00Z" }),
      report({ id: "D", state: "NEED_MORE_INFO" }),
      report({ id: "E", state: "VERIFIED_INTERNAL" }),
    ], NOW);
    expect(team.map((r) => r.id)).toEqual(["C", "B", "A"]);
    expect(researcher.map((r) => r.id)).toEqual(["D"]);
    expect(closed.map((r) => r.id)).toEqual(["E"]);
    expect([queueHeadline(0, 0), queueHeadline(0, 2), queueHeadline(1, 0), queueHeadline(3, 0), queueHeadline(12, 0)]).toEqual(["No open reports.", "Nothing needs you right now.", "One report needs you.", "Three reports need you.", "12 reports need you."]);
  });
});

describe("addresses", () => {
  it("round-trips and still understands links sent before the redesign", () => {
    expect(readRoute("?view=triage-members")).toEqual({ view: "people", report: null, tab: null });
    expect(readRoute("?view=nonsense").view).toBe("reports");
    expect(readRoute(routeHref({ report: "MER-1", tab: "fixes" }).split("?")[1])).toEqual({ view: "reports", report: "MER-1", tab: "fixes" });
    expect(routeHref({ view: "reports" })).toBe("/workspace");
  });
});

describe("deadlines", () => {
  it("lists missed deadlines first and never carries a report title", () => {
    const list = deadlinesFor([report({ id: "B", uuid: "b", title: "SECRET", slaTriageDue: "2026-12-22T14:00:00Z" }), report({ id: "A", uuid: "a", slaTriageDue: "2026-12-21T00:00:00Z", title: "SECRET" }), report({ id: "C" })], NOW);
    expect(list.map((d) => [d.reportId, d.late])).toEqual([["A", true], ["B", false]]);
    expect(JSON.stringify(list)).not.toContain("SECRET");
  });
});

describe("key session (FR-3.6)", () => {
  function Probe() {
    const key = useKeySession();
    const [text] = useSealed([SEALED]);
    return (
      <>
        <output>{text.state}:{text.text ?? ""}</output>
        <button type="button" onClick={() => void key.unlock("PRIVATE", "pass").catch(() => undefined)}>open</button>
        <button type="button" onClick={key.lock}>lock</button>
      </>
    );
  }
  const shown = () => screen.getByRole("status").textContent;

  it("reads sealed text only while unlocked, and stores nothing in the browser", async () => {
    vi.spyOn(openpgp, "unlockPrivateKeyArmored").mockResolvedValue({ fingerprint: "f".repeat(64), unlockedArmored: "OPEN" });
    vi.spyOn(openpgp, "decryptArmoredOpenPgpText").mockResolvedValue("the finding");
    renderWithMantine(<KeySessionProvider><Probe /></KeySessionProvider>);
    expect(shown()).toBe("locked:");
    fireEvent.click(screen.getByText("open"));
    await waitFor(() => expect(shown()).toBe("plain:the finding"));
    expect(JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }])).not.toMatch(/OPEN|the finding/);
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
    fireEvent.click(screen.getByText("lock"));
    expect(shown()).toBe("locked:");
  });

  it("drops text that finishes opening after the key was locked", async () => {
    let finish: (s: string) => void = () => undefined;
    vi.spyOn(openpgp, "unlockPrivateKeyArmored").mockResolvedValue({ fingerprint: "f".repeat(64), unlockedArmored: "OPEN" });
    const decrypt = vi.spyOn(openpgp, "decryptArmoredOpenPgpText").mockReturnValue(new Promise((r) => { finish = r; }));
    renderWithMantine(<KeySessionProvider><Probe /></KeySessionProvider>);
    fireEvent.click(screen.getByText("open"));
    await waitFor(() => expect(decrypt).toHaveBeenCalled());
    fireEvent.click(screen.getByText("lock"));
    await act(async () => { finish("the finding"); await Promise.resolve(); });
    expect(shown()).toBe("locked:");
  });

  it("locks itself after 15 minutes without use, and use puts that off (DEC-041)", async () => {
    vi.spyOn(openpgp, "unlockPrivateKeyArmored").mockResolvedValue({ fingerprint: "f".repeat(64), unlockedArmored: "OPEN" });
    vi.spyOn(openpgp, "decryptArmoredOpenPgpText").mockResolvedValue("the finding");
    vi.useFakeTimers();
    try {
      renderWithMantine(<KeySessionProvider><Probe /></KeySessionProvider>);
      const open = async () => { fireEvent.click(screen.getByText("open")); await act(async () => { await vi.advanceTimersByTimeAsync(0); }); };
      const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      expect(IDLE_LOCK_MS).toBe(15 * 60_000);
      await open();
      await wait(IDLE_LOCK_MS - 60_000);
      fireEvent.keyDown(window, { key: "a" });
      await wait(IDLE_LOCK_MS - 60_000);
      expect(shown()).toBe("plain:the finding");
      await wait(70_000);
      expect(shown()).toBe("locked:");

      // A laptop that slept: no timer ran, and the first movement must lock instead of counting as use.
      await open();
      expect(shown()).toBe("plain:the finding");
      vi.setSystemTime(Date.now() + IDLE_LOCK_MS);
      fireEvent.pointerMove(window);
      expect(shown()).toBe("locked:");
    } finally {
      vi.useRealTimers();
    }
  });

  it("stays locked with a wrong passphrase, and says when a text is not sealed to this key", async () => {
    const unlock = vi.spyOn(openpgp, "unlockPrivateKeyArmored").mockRejectedValueOnce(new Error("Incorrect key passphrase"));
    vi.spyOn(openpgp, "decryptArmoredOpenPgpText").mockRejectedValue(new Error("no session key"));
    renderWithMantine(<KeySessionProvider><Probe /></KeySessionProvider>);
    fireEvent.click(screen.getByText("open"));
    await waitFor(() => expect(unlock).toHaveBeenCalled());
    expect(shown()).toBe("locked:");
    unlock.mockResolvedValue({ fingerprint: "f".repeat(64), unlockedArmored: "OPEN" });
    fireEvent.click(screen.getByText("open"));
    await waitFor(() => expect(shown()).toBe("unreadable:"));
  });
});

describe("sealing", () => {
  it("does not send a researcher message when the researcher has no key", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => (String(url).endsWith("/u-1/keyring") ? new Response("RING") : json({ programId: "p1", guestPublicKey: null })));
    vi.spyOn(openpgp, "parseProgramKeyringArmor").mockReturnValue({ publicKeys: ["K"], recipientSetVersion: 2 } as never);
    await expect(sendReportMessage({ report: report({}), organizationId: "o1", lane: "RESEARCHER_ORG", text: "hello" })).rejects.toThrow("It was not sent");
    expect(f.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("refuses to seal a configuration without keys, or over the limit", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({}, 503));
    await expect(sealConfiguration(report({}), "o1", " ", "")).rejects.toThrow("Paste the configuration");
    await expect(sealConfiguration(report({}), "o1", "x".repeat(163_841), "")).rejects.toThrow("160 KiB");
    expect(f).not.toHaveBeenCalled();
    await expect(sealConfiguration(report({}), "o1", "deny all", "")).rejects.toThrow("keys could not be loaded");
  });
});

describe("CommitList (FR-6.2c)", () => {
  const commit = (n: number) => ({ sha: String(n).padStart(40, "a"), shortSha: `s${n}`, message: `Change ${n}`, fullMessage: "", authorName: "Dana", committedAt: "2026-12-20T10:00:00Z" });
  const show = (props: Partial<Parameters<typeof CommitList>[0]> = {}) => {
    const onSha = vi.fn();
    renderWithMantine(<CommitList organizationId="o1" report={report({ createdAt: "2026-12-21T00:00:00Z" })} connected branch="" onBranch={vi.fn()} sha="" onSha={onSha} {...props} />);
    return onSha;
  };

  it("loads older pages, and will not offer a commit whose retest failed", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const page = new URL(String(url), "http://x").searchParams.get("page");
      return json(page === "1" ? { commits: Array.from({ length: 30 }, (_, i) => commit(i)), hasMore: true, repo: "acme/api", branch: "trunk" } : { commits: [commit(30)], hasMore: false, repo: "acme/api", branch: "trunk" });
    });
    const onSha = show({ tried: [commit(0).sha] });
    expect((await screen.findByRole("radio", { name: /Change 0 .*Already tried|Change 0Dana.*Already tried/ }) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: /Change 1Dana/ }));
    expect(onSha).toHaveBeenCalledWith(commit(1).sha);
    fireEvent.click(screen.getByRole("button", { name: "Show older commits" }));
    expect(await screen.findByRole("radio", { name: /Change 30/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show older commits" })).toBeNull();
    expect(String(f.mock.calls[1][0])).toBe("/api/v1/organizations/o1/github/commits?reportId=u-1&page=2");
    // The repository and branch are the ones the server uses for this program.
    expect(screen.getByText("acme/api")).toBeTruthy();
    expect((screen.getByLabelText("Release branch") as HTMLInputElement).value).toBe("trunk");
    expect(screen.queryByLabelText(/Repository|token/i)).toBeNull();
    expect(screen.getAllByText(/Written before the report arrived/).length).toBeGreaterThan(0);
  });

  it("still lets a commit be pasted when the list cannot be loaded", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ message: "Repository not found." }, 404));
    const onSha = show();
    expect(await screen.findByText(/Repository not found/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Commit/), { target: { value: ` ${"b".repeat(40)} ` } });
    expect(onSha).toHaveBeenCalledWith("b".repeat(40));
  });

  it("sends people to Settings, and asks for no commit, when no account is connected", () => {
    const f = vi.spyOn(globalThis, "fetch");
    show({ connected: false });
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/settings#github");
    expect(screen.queryByLabelText(/^Commit/)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
});

describe("history (FR-8.5)", () => {
  it("treats anything but an explicit valid answer as a failure", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json({ eventsChecked: 5 })).mockResolvedValueOnce(json({ valid: "true" }));
    expect((await checkChain("o1")).valid).toBe(false);
    expect((await checkChain("o1")).valid).toBe(false);
  });

  it("names each action, links its report and warns when the chain is broken", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => String(url).includes("verify")
      ? json({ valid: false, eventsChecked: 2, errors: ["Entry 2 does not match"] })
      : json([
        { id: "e2", reportId: "u-1", tenantSeqNo: "7", actorType: "DEFENDER", action: "REMEDIATION_DEPLOYED", eventDigest: "a".repeat(64), timestamp: "2026-12-20T10:00:00Z" },
        { id: "e1", reportId: null, tenantSeqNo: "3", actorType: "SYSTEM", action: "SOME_NEW_ACTION", eventDigest: "b".repeat(64), timestamp: "2026-12-19T10:00:00Z" },
      ]));
    const onOpen = vi.fn();
    renderWithMantine(<HistoryView orgId="o1" reports={[report({})]} onOpen={onOpen} />);
    expect(await screen.findByText("Fix went live")).toBeTruthy();
    expect(screen.getByText("Some new action")).toBeTruthy();
    expect(await screen.findByText("The history does not add up")).toBeTruthy();
    expect(screen.queryByText("Nothing in the history has been changed.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "MER-1" }));
    expect(onOpen).toHaveBeenCalledWith("MER-1");
  });

  it("does not show an empty history when loading failed", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => json({ message: "no" }, 403));
    renderWithMantine(<HistoryView orgId="o1" reports={[]} onOpen={vi.fn()} />);
    expect(await screen.findByText("The history could not be loaded")).toBeTruthy();
    expect(screen.queryByText("Nothing has happened yet.")).toBeNull();
  });
});
