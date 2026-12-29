import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import WorkspacePage from "@/app/workspace/page";
import * as reportCrypto from "@/lib/report-crypto";

const SHA = "c4f92d8e01b7a2d3f4e5a6b7c8d9e0f1a2b3c4d5";
const realOrgId = "org-real-999";
const secondOrgId = "org-beta-888";

function buildFetchMock(opts?: {
  meStatus?: number;
  meThrow?: boolean;
  orgId?: string;
  orgSlug?: string;
  createWorkspaceFail?: boolean;
  assignFail?: boolean;
  state?: string;
  reportsStatus?: number;
  role?: string;
}) {
  const orgId = opts?.orgId ?? realOrgId;
  const orgSlug = opts?.orgSlug ?? "real-corp";

  const inbox = { archived: false, read: false };
  let serverReportState = opts?.state ?? "FIX_PROPOSED"; // the mock server remembers transitions, like the real one
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = (init?.method || "GET").toUpperCase();

    if (url.includes("/api/auth/me")) {
      if (opts?.meThrow) throw new Error("Auth network failure");
      if (opts?.meStatus && opts.meStatus !== 200) {
        return new Response(null, { status: opts.meStatus });
      }
      return new Response(
        JSON.stringify({
          user: { id: "u1", email: "owner@acme.com", fullName: "Alice Owner", mfaEnabled: true, avatarUrl: null },
          memberships: [
            {
              organizationId: orgId,
              organizationName: "Real Corp",
              organizationSlug: orgSlug,
              role: opts?.role ?? "ORG_OWNER",
              domain: "real.com",
              domainVerified: true,
              onboardingCompletedAt: "2026-12-01T00:00:00Z",
            },
            {
              organizationId: secondOrgId,
              organizationName: "Beta Org",
              organizationSlug: "beta-org",
              role: "ORG_OWNER",
              domain: "beta.com",
              domainVerified: true,
              onboardingCompletedAt: "2026-12-01T00:00:00Z",
            },
          ],
        }),
        { status: 200 },
      );
    }

    if (url.includes("/api/auth/mfa/step-up")) {
      return new Response(JSON.stringify({ verified: true }), { status: 200 });
    }

    if (url.includes("/defenders/def-1/offboard") && method === "POST") {
      return new Response(
        JSON.stringify({ success: true, recipientSetVersion: 2, removedRecipients: 1, affectedReportIds: ["r1"], rewrapRequired: true }),
        { status: 200 },
      );
    }

    if (url.includes("/api/auth/logout")) {
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }

    if (url.includes("/api/auth/create-workspace")) {
      if (opts?.createWorkspaceFail) {
        return new Response(JSON.stringify({ message: "Workspace slug conflict" }), { status: 409 });
      }
      return new Response(JSON.stringify({ organization: { slug: "new-co" } }), { status: 201 });
    }

    if (url.includes("/api/v1/programs") && method === "GET") {
      return new Response(
        JSON.stringify([
          {
            id: "srv-prog-1",
            name: "Server Core VDP",
            slug: "server-core",
            visibility: "PUBLIC",
            inScope: ["https://api.real.com"],
            activeReportsCount: 1,
            defendersCount: 2,
          },
        ]),
        { status: 200 },
      );
    }

    if (url.includes("/api/v1/programs") && method === "POST") {
      return new Response(
        JSON.stringify({
          program: {
            id: "srv-prog-new",
            name: "Mobile App VDP",
            slug: "mobile-app",
            visibility: "PUBLIC",
            inScope: ["https://m.real.com"],
            activeReportsCount: 0,
            defendersCount: 1,
          },
        }),
        { status: 201 },
      );
    }

    if (url.includes("/api/v1/defenders") && method === "GET") {
      return new Response(
        JSON.stringify([
          {
            id: "def-1",
            userId: "u-def-1",
            name: "Bob Triager",
            email: "bob@real.com",
            role: "TRIAGER",
            programId: "srv-prog-1",
            programName: "Server Core VDP",
            status: "ACTIVE",
          },
        ]),
        { status: 200 },
      );
    }

    if (url.includes("/api/v1/invitations")) {
      return new Response(
        JSON.stringify({
          success: true,
          onboardingUrl: "http://localhost:3000/onboarding?token=inv1",
          directAccepted: false,
          message: "Invite sent to carol@real.com",
        }),
        { status: 201 },
      );
    }

    if (url.includes("/api/v1/notifications/inbox")) {
      const row = { id: "n-1", organizationId: orgId, reportId: "uuid-srv-1", eventType: "REPORT_ASSIGNED", displayId: "SRV-01", operationalLabel: null, fromState: null, toState: null, archivedAt: null, createdAt: "2026-12-20T10:00:00Z" };
      if (method === "GET") return new Response(JSON.stringify({ items: inbox.archived ? [] : [{ ...row, readAt: inbox.read ? "2026-12-21T10:00:00Z" : null }], hasMore: false, unread: inbox.read || inbox.archived ? 0 : 1 }), { status: 200 });
      if (url.endsWith("/archive")) inbox.archived = true;
      if (url.endsWith("/unarchive")) inbox.archived = false;
      if (url.endsWith("/read")) inbox.read = true;
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }

    if (url.includes("/api/v1/audit/")) {
      return new Response(JSON.stringify(url.includes("verify") ? { valid: true, eventsChecked: 3 } : []), { status: 200 });
    }

    if (url.includes("/discussions") && method === "GET") {
      return new Response(
        JSON.stringify([
          {
            id: "srv-msg-1",
            reportId: "SRV-01",
            reportUuid: "uuid-srv-1",
            senderName: "Alice Owner",
            senderRole: "Organization Owner",
            senderActorType: "DEFENDER",
            lane: "RESEARCHER_ORG",
            content: "Initial synced message",
            createdAt: "Just now",
            isEncrypted: true,
          },
        ]),
        { status: 200 },
      );
    }

    if (url.includes("/discussions") && method === "POST") {
      return new Response(
        JSON.stringify({
          success: true,
          message: {
            id: "srv-msg-posted",
            reportId: "SRV-01",
            reportUuid: "uuid-srv-1",
            senderName: "Alice Owner",
            senderRole: "Organization Owner",
            senderActorType: "DEFENDER",
            lane: "RESEARCHER_ORG",
            content: "Saved on server",
            createdAt: "Just now",
            isEncrypted: true,
          },
        }),
        { status: 201 },
      );
    }

    if (url.includes("/remediation") && method === "GET") {
      return new Response(
        JSON.stringify({
          id: "remediation-0",
          attemptNo: 2,
          status: "PROPOSED",
          commitSha: "c4f92d8e01b7a2d3f4e5a6b7c8d9e0f1a2b3c4d5",
          targetBranch: "main",
          deploymentEnv: "Production",
          deployedVersion: "v1.2.0",
        }),
        { status: 200 },
      );
    }

    if (url.includes("/remediation") && method === "POST") {
      return new Response(JSON.stringify({ success: true, remediation: { id: "remediation-1", attemptNo: 3 } }), { status: 201 });
    }

    if (url.includes("/assign") && method === "PATCH") {
      if (opts?.assignFail) {
        throw new Error("Assign network error");
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }

    if (/\/api\/v1\/reports\/[^/]+$/.test(url) && method === "GET") {
      return new Response(JSON.stringify({ id: "uuid-srv-1", state: serverReportState, stateVersion: 1 }), { status: 200 });
    }

    if (url.endsWith("/state") && method === "PATCH") {
      const target = JSON.parse(String(init?.body || "{}")).targetState || "ACCEPTED";
      serverReportState = target;
      return new Response(JSON.stringify({ success: true, state: target, stateVersion: 2 }), { status: 200 });
    }

    if (url.includes("/api/v1/reports") && method === "GET") {
      if (opts?.reportsStatus) return new Response("{}", { status: opts.reportsStatus });
      return new Response(
        JSON.stringify({ nextCursor: null, total: 1, items: [
          {
            id: "SRV-01",
            uuid: "uuid-srv-1",
            reportId: "SRV-01",
            title: "Server Synced IDOR",
            programSlug: "server-core",
            programName: "Server Core VDP",
            severity: "High",
            cvss: 8.1,
            status: serverReportState,
            state: serverReportState,
            stateVersion: 1,
            targetAsset: "https://api.real.com/orders",
            reporter: "Alex Rivera",
            summary: "Cross-tenant export read",
            updatedAt: "5m ago",
            version: "v1.2.0",
          },
        ] }),
        { status: 200 },
      );
    }

    if (url.includes("/github/verify-commit")) {
      return new Response(
        JSON.stringify({
          verified: true,
          data: {
            sha: "c4f92d8e01b7a2d3f4e5a6b7c8d9e0f1a2b3c4d5",
            shortSha: "c4f92d8",
            message: "Patch IDOR",
            authorName: "Alice",
            authorEmail: "alice@real.com",
            authorDate: "2026-12-01",
            gpgVerified: true,
            gpgReason: "valid",
            htmlUrl: "https://github.com/real-corp/api/commit/c4f92d8",
            repoUrl: "https://github.com/real-corp/api",
            targetBranch: "release",
            comparisonStatus: "identical",
          },
        }),
        { status: 200 },
      );
    }

    if (url.includes("/github") && url.includes("/v1/organizations/")) {
      return new Response(
        JSON.stringify({
          connected: true,
          hasToken: true,
          user: { login: "alice", name: "Alice", avatarUrl: "", htmlUrl: "", publicRepos: 1, totalPrivateRepos: 0, orgs: [] },
          selectedRepo: "real-corp/api",
          selectedBranch: "release",
        }),
        { status: 200 },
      );
    }

    return new Response(JSON.stringify({ ok: true, repos: [], commits: [] }), { status: 200 });
  });
}

type FetchMock = ReturnType<typeof buildFetchMock>;
/** Every call that changes something, in order. */
const writes = (f: FetchMock) =>
  f.mock.calls
    .filter(([, init]) => init?.method && init.method !== "GET")
    .map(([url, init]) => ({ call: `${init!.method} ${String(url)}`, body: JSON.parse(String(init!.body ?? "{}")) }))
    .filter(({ call }) => call.includes("/api/v1/") && !call.endsWith("/verify-commit")); // Asking GitHub changes nothing.
const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole("button", { name }));

describe("Workspace page", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.history.replaceState({}, "", "/workspace");
  });

  it("shows nothing of a workspace to a signed-out visitor", async () => {
    const f = buildFetchMock({ meStatus: 401 });
    renderWithMantine(<WorkspacePage />);
    await waitFor(() => expect(f).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    expect(f.mock.calls.every(([url]) => String(url).includes("/api/auth/me"))).toBe(true);
    expect(screen.queryByText("Real Corp")).toBeNull();
  });

  it("says when the server cannot be reached, and tries again", async () => {
    buildFetchMock({ meThrow: true });
    renderWithMantine(<WorkspacePage />);
    expect(await screen.findByText("Your workspace could not be opened.")).toBeTruthy();
    expect(screen.getByText("Auth network failure")).toBeTruthy();
    vi.restoreAllMocks();
    buildFetchMock();
    await click("Try again");
    expect(await screen.findByText("Server Synced IDOR")).toBeTruthy();
  });

  it("never passes a failed list off as an empty queue", async () => {
    buildFetchMock({ reportsStatus: 503 });
    renderWithMantine(<WorkspacePage />);
    expect(await screen.findByText("Your reports could not be loaded.")).toBeTruthy();
    expect(screen.queryByText("No reports yet.")).toBeNull();
  });

  it("opens a report from the queue and comes back", async () => {
    buildFetchMock();
    renderWithMantine(<WorkspacePage />);
    expect(await screen.findByRole("heading", { name: "One report needs you." })).toBeTruthy();
    fireEvent.click(screen.getByText("Server Synced IDOR").closest("a")!);
    expect(await screen.findByRole("heading", { name: "Is the fix live?" })).toBeTruthy();
    expect(window.location.search).toBe("?report=SRV-01");
    fireEvent.click(screen.getByRole("tab", { name: "Conversation" }));
    expect(await screen.findByText("Initial synced message")).toBeTruthy();
    expect(window.location.search).toBe("?report=SRV-01&tab=conversation");
    await click("All reports");
    expect(await screen.findByRole("heading", { name: "One report needs you." })).toBeTruthy();
  });

  it("says so when a report is not in this workspace", async () => {
    window.history.replaceState({}, "", "/workspace?report=OTHER-9");
    buildFetchMock();
    renderWithMantine(<WorkspacePage />);
    expect(await screen.findByText("OTHER-9 is not in this workspace.")).toBeTruthy();
  });

  it("links a commit only after GitHub confirmed it, then moves the report (FR-6.1a)", async () => {
    window.history.replaceState({}, "", "/workspace?report=SRV-01");
    const f = buildFetchMock({ state: "ACCEPTED" });
    renderWithMantine(<WorkspacePage />);
    await click("Link a fix");
    fireEvent.change(await screen.findByLabelText(/^Commit/), { target: { value: SHA } });
    await click("Check this commit");
    expect(await screen.findByText("GitHub has this commit on the release branch.")).toBeTruthy();
    expect(writes(f)).toEqual([]);
    await click("Link this fix");
    await waitFor(() => expect(writes(f)).toHaveLength(2));
    const [saved, moved] = writes(f);
    expect(saved.call).toBe("POST /api/v1/reports/uuid-srv-1/remediation");
    expect(saved.body).toMatchObject({ commitSha: SHA, targetBranch: "release" });
    expect(moved.call).toBe("PATCH /api/v1/reports/uuid-srv-1/state");
    expect(moved.body.targetState).toBe("FIX_PROPOSED");
  });

  it("records where the fix runs before asking for the retest of that attempt (FR-6.1b)", async () => {
    window.history.replaceState({}, "", "/workspace?report=SRV-01");
    const f = buildFetchMock();
    renderWithMantine(<WorkspacePage />);
    await waitFor(() => expect((screen.getByRole("button", { name: "It is live" }) as HTMLButtonElement).disabled).toBe(false));
    await click("It is live");
    await click("Ask for a retest");
    expect(await screen.findByText("Enter the version or tag that is running.")).toBeTruthy();
    expect(writes(f)).toEqual([]);
    fireEvent.change(screen.getByLabelText(/Version or tag/), { target: { value: "v1.2.1" } });
    await click("Ask for a retest");
    await waitFor(() => expect(writes(f)).toHaveLength(2));
    const [saved, moved] = writes(f);
    expect(saved.body).toMatchObject({ status: "DEPLOYED", commitSha: SHA, deploymentEnv: "Production", deployedVersion: "v1.2.1" });
    expect(moved.body).toMatchObject({ targetState: "RETEST_PENDING", remediationRecordId: "remediation-1" });
  });

  it("cancels a fix only with a reason, sealed for the team (FR-6.1d)", async () => {
    window.history.replaceState({}, "", "/workspace?report=SRV-01");
    const f = buildFetchMock();
    renderWithMantine(<WorkspacePage />);
    const seal = vi.spyOn(reportCrypto, "encryptReportNote").mockResolvedValue({ armored: "SEALED-REASON", seipdv2BodySha256: "a".repeat(64), recipientSetVersion: 2 });
    await click("Cancel this fix");
    expect((await screen.findByRole("button", { name: "Cancel the fix" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^Why/), { target: { value: "Wrong branch" } });
    expect(writes(f)).toEqual([]);
    await click("Cancel the fix");
    await waitFor(() => expect(writes(f)).toHaveLength(1));
    expect(seal).toHaveBeenCalledWith(expect.objectContaining({ audience: "internal", plaintext: "Wrong branch" }));
    expect(writes(f)[0].body).toMatchObject({ targetState: "ACCEPTED", auditJustificationCiphertext: "SEALED-REASON" });
    expect(JSON.stringify(writes(f))).not.toContain("Wrong branch");
    expect(await screen.findByRole("heading", { name: "Fix it, then link the fix." })).toBeTruthy();
  });

  it("shows a refused assignment and keeps the old name", async () => {
    window.history.replaceState({}, "", "/workspace?report=SRV-01");
    buildFetchMock({ assignFail: true });
    renderWithMantine(<WorkspacePage />);
    const box = await screen.findByRole("combobox", { name: "Assigned to" });
    fireEvent.click(box);
    fireEvent.click(await screen.findByRole("option", { name: "Bob Triager", hidden: true }));
    expect(await screen.findByText("Assign network error")).toBeTruthy();
    expect((box as HTMLInputElement).value).not.toBe("Bob Triager");
  });

  it("gives a read-only member no way to change a report", async () => {
    window.history.replaceState({}, "", "/workspace?report=SRV-01");
    buildFetchMock({ role: "ORG_READONLY" });
    renderWithMantine(<WorkspacePage />);
    expect(await screen.findByText("Your role can read this report but not change it.")).toBeTruthy();
    for (const name of ["It is live", "Cancel this fix", "Change the score"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Assigned to" })).toBeNull();
  });

  it("switches workspace, remembers the choice and asks the server for the other lists", async () => {
    const f = buildFetchMock();
    renderWithMantine(<WorkspacePage />);
    await screen.findByText("Server Synced IDOR");
    await click("Real Corp");
    await click(/Beta Org/);
    await waitFor(() => expect(window.localStorage.getItem("bbt_active_org_u1")).toBe(secondOrgId));
    await waitFor(() => expect(f.mock.calls.some(([url, init]) => String(url).includes("/api/v1/reports") && JSON.stringify([url, init?.headers]).includes(secondOrgId))).toBe(true));
  });

  it("keeps the form open when the new workspace's address is taken", async () => {
    buildFetchMock({ createWorkspaceFail: true });
    renderWithMantine(<WorkspacePage />);
    await screen.findByText("Server Synced IDOR");
    await click("Real Corp");
    await click("New workspace");
    const dialog = await screen.findByRole("dialog", { name: "New workspace" });
    fireEvent.change(within(dialog).getByLabelText(/Company or team/), { target: { value: "New Co" } });
    expect((within(dialog).getByLabelText(/Workspace address/) as HTMLInputElement).value).toBe("new-co");
    fireEvent.click(within(dialog).getByRole("button", { name: "Create workspace" }));
    expect(await within(dialog).findByText("Workspace slug conflict")).toBeTruthy();
  });

  it("removes a member with a fresh code and lists what must be sealed again (FR-3.8a)", async () => {
    window.history.replaceState({}, "", "/workspace?view=people");
    const f = buildFetchMock();
    renderWithMantine(<WorkspacePage />);
    await click("Remove Bob Triager");
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/code/i), { target: { value: "123456" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove member" }));
    expect(await screen.findByText("Bob Triager was removed from Server Core VDP.")).toBeTruthy();
    expect(screen.getByText(/1 older report is still sealed to their key/)).toBeTruthy();
    const order = f.mock.calls.map(([url]) => String(url)).filter((u) => /step-up|offboard/.test(u));
    expect(order[0]).toContain("step-up");
    expect(order[1]).toContain("/defenders/def-1/offboard");
  });

  it.each([["programs", "Server Core VDP"], ["history", "Nothing in the history has been changed."], ["triage-members", "Bob Triager"]])("opens the %s view from its address", async (view, text) => {
    window.history.replaceState({}, "", `/workspace?view=${view}`);
    buildFetchMock();
    renderWithMantine(<WorkspacePage />);
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it("marks a notification read and brings an archived one back", async () => {
    const f = buildFetchMock();
    renderWithMantine(<WorkspacePage />);
    await click("Notifications, 1 unread");
    await click(/^Archive:/);
    expect(await screen.findByText("You are up to date.")).toBeTruthy();
    await click("Undo");
    await click(/^Mark read:/);
    // The marks live on the server, so they follow the person to every device (G-06).
    await waitFor(() => expect(writes(f).map((w) => w.call)).toEqual(["archive", "unarchive", "read"].map((a) => `POST /api/v1/notifications/inbox/n-1/${a}`)));
    expect(window.localStorage.getItem(`bbt_notices_${realOrgId}_u1`)).toBeNull();
  });

  it("finds a report by its number", async () => {
    buildFetchMock();
    renderWithMantine(<WorkspacePage />);
    await screen.findByText("Server Synced IDOR");
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const box = await screen.findByRole("combobox", { name: "Search this workspace" });
    fireEvent.change(box, { target: { value: "srv-01" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(window.location.search).toBe("?report=SRV-01"));
  });
});
