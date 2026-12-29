import { mapServerProgram } from "@/components/workspace/storage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { loadKeyring } from "./keyring";
import { BACKUP_MS, useLive } from "./live";
import { safeNextPath, withNext } from "./next-path";
import { noticeWords } from "./inbox-api";
import { deviceName } from "./security-api";
import { useInbox } from "./use-inbox";
import { openProgram } from "./open-program";

vi.mock("./openpgp-v6", () => ({ parseProgramKeyringArmor: (t: string) => ({ publicKeys: t ? ["K"] : [], recipientSetVersion: t ? 2 : null }) }));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

class FakeSource extends EventTarget {
  static all: FakeSource[] = [];
  closed = false;
  constructor(public url: string) { super(); FakeSource.all.push(this); }
  close() { this.closed = true; }
  say(type: string, data = {}) { this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) })); }
}
beforeEach(() => { FakeSource.all = []; vi.stubGlobal("EventSource", FakeSource); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("where to go after signing in", () => {
  it("only ever stays on this site", () => {
    for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "/a/..//evil.example", "/\t/evil.example", "javascript:alert(1)", "/auth/login?next=/x"]) expect(safeNextPath(bad), String(bad)).toBeNull();
    expect(safeNextPath("/invite?token=ab#x")).toBe("/invite?token=ab#x");
    expect(withNext("/auth/login", "/a?b=1&c=2")).toBe("/auth/login?next=%2Fa%3Fb%3D1%26c%3D2");
    expect(withNext("/auth/login", null)).toBe("/auth/login");
  });
});

describe("live updates (G-26)", () => {
  it("shares one stream, listens only to what is wanted, catches up after a break and closes", () => {
    vi.useFakeTimers();
    const a = vi.fn(), b = vi.fn();
    const one = renderHook(() => useLive("o1", a));
    const two = renderHook(() => useLive("o1", b, { wants: (c) => c.kind === "INBOX" }));
    expect(FakeSource.all.map((s) => s.url)).toEqual(["/api/v1/live?orgId=o1"]);
    const [source] = FakeSource.all;
    source.say("ready");
    source.say("change", { kind: "REPORT", reportId: "r" });
    source.say("change", { kind: "REPORT", reportId: "r" });
    vi.advanceTimersByTime(300);
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([1, 0]);
    source.say("ready"); // the stream was cut and came back
    vi.advanceTimersByTime(300);
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([2, 1]);
    vi.advanceTimersByTime(BACKUP_MS + 300);
    expect(a).toHaveBeenCalledTimes(3);
    one.unmount();
    expect(source.closed).toBe(false);
    two.unmount();
    expect(source.closed).toBe(true);
  });
});

describe("programs", () => {
  it("knows a program is paused from the field the API sends, so an owner can open it again", () => {
    expect(mapServerProgram({ id: "p", slug: "p", submissionsPausedAt: "2026-12-22T00:00:00.000Z" }).paused).toBe(true);
    expect(mapServerProgram({ id: "p", slug: "p", submissionsPausedAt: null }).paused).toBe(false);
  });
});

describe("inbox (G-06)", () => {
  const item = { id: "n1", organizationId: "o", reportId: "r", eventType: "REPORT_ASSIGNED", displayId: "A-1", operationalLabel: null, fromState: null, toState: null, readAt: null, archivedAt: null, createdAt: "2026-12-20T00:00:00Z" };
  it("puts a notification back, with the reason, when the server refuses the change", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_u, init) => (init?.method === "POST" ? json({ message: "Not yours." }, 404) : json({ items: [item], hasMore: false, unread: 1 })));
    const { result } = renderHook(() => useInbox("o"));
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    await act(() => result.current.act("n1", "delete"));
    await waitFor(() => expect(result.current.error).toContain("Not yours."));
    expect(result.current.items).toHaveLength(1);
  });
  it("has words for events it has never heard of, and never for their contents", () => {
    expect(noticeWords({ eventType: "SOMETHING_NEW", displayId: "A-1", toState: null }).title).toBe("A-1 changed");
  });
});

describe("keys and programs", () => {
  it("never seals to an empty keyring, and repeats the server's refusal", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(""));
    await expect(loadKeyring("/k")).rejects.toThrow("nothing was sent");
    f.mockResolvedValueOnce(json({ message: "No recovery key yet." }, 404));
    await expect(loadKeyring("/k")).rejects.toThrow("No recovery key yet.");
  });
  it("falls back to an invitation-only program and its own keyring (G-27)", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (u) => (String(u).includes("/hunter/") ? json({ id: "p", slug: "quiet" }) : json({}, 404)));
    expect(await openProgram("quiet")).toMatchObject({ keyringPath: "/api/v1/hunter/programs/quiet/keyring" });
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => json({}, 403));
    expect(await openProgram("quiet")).toBeNull();
  });
  it("names a device from what the browser says", () => {
    expect(deviceName("Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0")).toBe("Firefox on Linux");
    expect(deviceName(null)).toBe("Unknown device");
  });
});
