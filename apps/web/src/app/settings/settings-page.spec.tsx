import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import SettingsPage from "./page";

const ORG = "11111111-1111-4111-8111-111111111111";

function mockServer(role: string, extra: (url: string, init?: RequestInit) => Response | null = () => null) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const custom = extra(url, init);
    if (custom) return custom;
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
    if (url.startsWith("/api/auth/me")) {
      return json({
        user: { id: "u-1", email: "owner@acme.test", fullName: "Olu Owner", mfaEnabled: true },
        memberships: [{ organizationId: ORG, organizationName: "Acme", organizationSlug: "acme", role, domain: null, domainVerified: false }],
      });
    }
    if (url.startsWith("/api/v1/defenders")) {
      return json([{ id: "d-1", userId: "u-2", name: "Dana", email: "dana@acme.test", role: "TRIAGER", programId: "p-1", programName: "Core", keyFingerprint: "a".repeat(64) }]);
    }
    if (url.startsWith("/api/v1/programs")) return json([{ id: "p-1", name: "Core", slug: "core", visibility: "PUBLIC", inScope: ["api.acme.test"] }]);
    if (url === "/api/v1/keys") return json([{ id: "k-1", fingerprint: "b".repeat(64), isActive: true, createdAt: "2026-12-01T00:00:00Z", revokedAt: null }]);
    if (url === "/api/v1/rewrap/pending") return json([]);
    if (url.includes("/github")) return json(null);
    if (url === "/api/v1/notifications/slack") return json({ configured: false });
    return json({ message: "unexpected" }, 404);
  });
}

function open(section: string) {
  window.history.replaceState(null, "", `/settings#${section}`);
  return renderWithMantine(<SettingsPage />);
}
const wait = { timeout: 5000 };

describe("Settings page (SCR-10/11)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
  });

  it("gives the owner every section, one at a time, with live data", async () => {
    mockServer("ORG_OWNER");
    open("keys");
    expect(await screen.findByText("Active", {}, wait)).toBeTruthy();
    const go = (id: string) => { window.location.hash = id; };
    go("recovery");
    expect(await screen.findByRole("button", { name: /Make, test and download/ }, wait)).toBeTruthy();
    go("github");
    expect(await screen.findByRole("button", { name: "Save connection" }, wait)).toBeTruthy();
    go("reencrypt"); // the name used in older links
    expect(await screen.findByText("Every report is sealed for the right people.", {}, wait)).toBeTruthy();
  });

  it.each([
    ["recovery", "Only the organization owner can replace the recovery key."],
    ["github", "Only the organization owner can change the GitHub connection."],
    ["slack", "Only organization owners and admins can see notification settings."],
  ])("hides owner-only controls in %s from a defender", async (section, text) => {
    mockServer("ORG_DEFENDER");
    open(section);
    expect(await screen.findByText(text, {}, wait)).toBeTruthy();
    expect(screen.queryByLabelText(/Authenticator code/i)).toBeNull();
  });

  it("revokes a key only after the step-up code, then lists the reports to re-seal", async () => {
    let pending: unknown[] = [];
    const fetchSpy = mockServer("ORG_OWNER", (url) => {
      if (url === "/api/auth/mfa/step-up") return new Response(JSON.stringify({ verified: true }), { status: 200 });
      if (url === "/api/v1/keys/k-1/revoke") {
        pending = [{ reportId: "r-1", displayId: "COR-01", programSlug: "core", reportRecipientVersion: 1, targetRecipientSetVersion: 2, callerCanRewrap: false }];
        return new Response(
          JSON.stringify({ keyId: "k-1", alreadyRevoked: false, rewrapRequired: true, organizations: [{ organizationId: ORG, affectedReportIds: ["r-1"], removedRecipients: 1 }] }),
          { status: 200 },
        );
      }
      if (url === "/api/v1/rewrap/pending") return new Response(JSON.stringify(pending), { status: 200 });
      return null;
    });
    open("keys");
    fireEvent.click(await screen.findByRole("button", { name: "Revoke" }, wait));
    const dialog = await screen.findByRole("group", { name: "Confirm key revocation" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Revoke key" }));
    expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("/revoke"))).toBe(false);

    fireEvent.change(within(dialog).getByLabelText(/Authenticator code/i), { target: { value: "123456" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Revoke key" }));
    expect(await screen.findByText(/removed from 1 report/)).toBeTruthy();
    window.location.hash = "reseal";
    await waitFor(() => expect(screen.getByText("COR-01")).toBeTruthy());
    expect(screen.getByText("Your key cannot open it. A defender who can must do this.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /re-seal/i })).toBeNull();
  });

  it("lets a researcher in no workspace reach their own keys, and nothing else", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => new Response(JSON.stringify(String(url).includes("/api/auth/me") ? { user: { id: "u-9", email: "r@example.com", fullName: null, mfaEnabled: false }, memberships: [] } : []), { status: 200 }));
    open("recovery");
    expect(await screen.findByRole("heading", { name: "Your keys" }, wait)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Make and download the key" }, wait)).toBeTruthy();
    expect(screen.queryByText(/Recovery key|GitHub|Slack/)).toBeNull();
  });

  it("connects Slack only with a Slack webhook URL and a step-up code, and never echoes the URL", async () => {
    const hook = "https://hooks.slack.com/services/T0ABCDEF/B0ABCDEF/abcdefghijklmnopqrstuvwx";
    const calls: string[] = [];
    mockServer("ORG_OWNER", (url, init) => {
      if (url === "/api/auth/mfa/step-up") {
        calls.push("step-up");
        return new Response(JSON.stringify({ verified: true }), { status: 200 });
      }
      if (url === "/api/v1/notifications/slack" && init?.method === "PUT") {
        calls.push(`put:${JSON.parse(String(init.body)).webhookUrl}`);
        return new Response(JSON.stringify({ configured: true }), { status: 200 });
      }
      return null;
    });
    open("slack");
    const connect = await screen.findByRole("button", { name: "Connect Slack" }, { timeout: 5000 });
    const section = connect.closest("section") ?? document.body;
    fireEvent.change(within(section as HTMLElement).getByLabelText(/Webhook URL/), { target: { value: "https://example.com/hook" } });
    fireEvent.click(connect);
    expect(await screen.findByText(/Paste a Slack incoming webhook URL/)).toBeTruthy();
    expect(calls).toEqual([]);

    fireEvent.change(within(section as HTMLElement).getByLabelText(/Webhook URL/), { target: { value: hook } });
    fireEvent.change(within(section as HTMLElement).getByLabelText(/Authenticator code/i), { target: { value: "123456" } });
    fireEvent.click(connect);
    expect(await screen.findByText(/Saved\. New reports/)).toBeTruthy();
    expect(calls).toEqual(["step-up", `put:${hook}`]);
    expect(screen.getByText("Connected")).toBeTruthy();
    expect(document.body.textContent).not.toContain(hook);
  });

  it("goes to the workspace and back in place, without asking again who is signed in", async () => {
    const fetchSpy = mockServer("ORG_OWNER");
    const asked = (part: string) => fetchSpy.mock.calls.filter(([u]) => String(u).startsWith(part)).length;
    open("devices");
    await screen.findByRole("heading", { name: "Devices" }, wait);
    const nav = screen.getAllByRole("navigation", { name: "Workspace" })[0];
    const lists = asked("/api/v1/programs"), signIns = asked("/api/auth/me");
    fireEvent.click(within(nav).getByRole("link", { name: "Programs" }));
    expect(await screen.findByRole("heading", { name: "Programs", level: 1 }, wait)).toBeTruthy();
    expect(window.location.pathname + window.location.search).toBe("/workspace?view=programs");
    await waitFor(() => expect(asked("/api/v1/programs")).toBeGreaterThan(lists));
    fireEvent.click(within(nav).getByRole("link", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Your keys" }, wait)).toBeTruthy();
    expect(asked("/api/auth/me")).toBe(signIns);
  });

  it("sends an old link to the member list to the team page", async () => {
    mockServer("ORG_OWNER");
    open("members");
    expect(await screen.findByRole("heading", { name: "Team", level: 1 }, wait)).toBeTruthy();
    expect(window.location.search).toBe("?view=people");
  });
});
