import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import type { SealedFile } from "@/lib/attachments-client";
import type { Membership, ReportItem } from "../types";
import { SetupNotice } from "../shell/SetupNotice";
import { FixDrawer } from "./FixDrawer";
import { FilesPanel } from "./tabs/FilesPanel";

const opened = vi.hoisted(() => vi.fn(async (file: { downloadUrl: string | null }) => `from ${file.downloadUrl}`));
vi.mock("@/lib/attachments-client", async (real) => ({ ...(await real<object>()), openSealedFile: opened, sealAndUploadFile: vi.fn(async (channel: { reserve: (b: object) => Promise<Response> }) => { await channel.reserve({ exactCiphertextBytes: 1, ciphertextSha256: "a" }); return `stored-${++n}`; }) }));
vi.mock("../key-session", () => ({ useKeySession: () => ({ unlocked: true, askToUnlock: vi.fn(), withKey: (f: (k: string) => unknown) => f("key") }), useSealed: (all: string[]) => all.map((text) => ({ state: "plain", text })) }));
vi.mock("@/lib/keyring", () => ({ loadReportKeyring: vi.fn(async () => ({ publicKeys: ["TEAM"], recipientSetVersion: 1 })) }));
vi.mock("@/lib/openpgp-v6", () => ({ computeUtf8Sha256Hex: async () => "c".repeat(64), encryptForRecipients: async () => ({ armored: "SEALED" }) }));
let n = 0;

const report = { id: "WSP-1", uuid: "u-1", state: "ACCEPTED", createdAt: "2026-12-20T00:00:00Z" } as ReportItem;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const row = (id: string, area: string | null, link: string): SealedFile => ({ id, area, fileBytes: 10, ciphertextSha256: "a", originalFilenameCiphertext: `${id}.txt`, encryptedFileKeyPacket: "k", downloadUrl: link, createdAt: "2026-12-26T00:00:00Z" });
afterEach(() => { vi.restoreAllMocks(); opened.mockClear(); window.localStorage.clear(); });

describe("files of a report (DEC-048)", () => {
  it("keeps the researcher's proof and the team's files apart, and opens a file with a new link", async () => {
    let asked = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => { asked += 1; return json([row("old", null, `link-${asked}`), row("theirs", "RESEARCHER", "x"), row("notes", "TEAM_ONLY", "x"), row("reply", "TEAM_SHARED", "x")]); });
    renderWithMantine(<FilesPanel report={report} organizationId="o1" canWrite />);
    const theirs = within(await screen.findByTestId("files-researcher")), team = within(screen.getByTestId("files-team"));
    expect(await theirs.findByText("theirs.txt")).toBeTruthy();
    expect(theirs.queryByText("notes.txt")).toBeNull();
    // Nothing can be added to what the researcher sent.
    expect(theirs.queryByText(/Add/)).toBeNull();
    expect(team.getByText(/team only/)).toBeTruthy();
    expect(team.getByText(/the researcher can open it/)).toBeTruthy();
    expect(team.getByRole("button", { name: "Add for the team" })).toBeTruthy();
    expect(team.getByRole("button", { name: "Send to the researcher" })).toBeTruthy();
    fireEvent.click(theirs.getByRole("button", { name: "Open old.txt" }));
    expect(await theirs.findByText(/from link-2 matches its fingerprint/)).toBeTruthy();
  });
});

describe("the fix form (DEC-048)", () => {
  it("asks for a commit first, and takes a configuration only with proof for the team", async () => {
    const calls: Array<[string, string]> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => { calls.push([String(url), String(init?.body ?? "")]); return String(url).endsWith("/github") ? json({ hasToken: false }) : json({ success: true, remediation: { id: "r" }, stateVersion: 1 }); });
    const done = vi.fn();
    renderWithMantine(<FixDrawer opened onClose={vi.fn()} report={report} organizationId="o1" tried={[]} onDone={done} />);
    expect(await screen.findByText("Which commit fixed it?")).toBeTruthy();
    expect(screen.queryByLabelText(/What was changed/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "It was a configuration change" }));
    expect(screen.getByText("Which configuration fixed it?")).toBeTruthy();
    expect(screen.getByText("GitHub cannot check this, so proof is required.")).toBeTruthy();
    const link = () => screen.getByRole("button", { name: "Link this configuration change" }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText(/What was changed/), { target: { value: "deny all" } });
    expect(link().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Proof of the change"), { target: { files: [new File(["x"], "rule.png")] } });
    expect(await screen.findByText("rule.png")).toBeTruthy();
    expect(link().disabled).toBe(false);
    fireEvent.click(link());
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(calls.find(([u]) => u.endsWith("/attachments/reserve"))?.[1]).toContain('"area":"FIX_PROOF"');
    expect(JSON.parse(calls.find(([u]) => u.endsWith("/remediation"))![1])).toMatchObject({ evidenceType: "CONFIG_INFRASTRUCTURE", proofAttachmentIds: [expect.stringMatching(/^stored-/)] });
  });
});

describe("setup reminder (DEC-048)", () => {
  const org = { organizationId: "o1", organizationName: "Acme", organizationSlug: "acme", role: "ORG_OWNER", onboardingCompletedAt: null } as Membership;
  const show = (over: Partial<Membership>) => renderWithMantine(<SetupNotice org={{ ...org, ...over }} inSettings={false} onFollow={() => () => undefined} />);
  it("leads back to unfinished setup, then asks for GitHub until it is connected or put off", async () => {
    const f = vi.spyOn(globalThis, "fetch").mockImplementation(async () => json({ hasToken: false }));
    const first = show({});
    expect(screen.getByRole("link", { name: "Continue setup" }).getAttribute("href")).toBe("/onboarding?slug=acme");
    expect(f).not.toHaveBeenCalled();
    first.unmount();
    const defender = show({ role: "ORG_DEFENDER" });
    expect(screen.queryByRole("status")).toBeNull();
    defender.unmount();
    const finished = show({ onboardingCompletedAt: "2026-12-25T00:00:00Z" });
    expect(await screen.findByText("Connect your GitHub account.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Hide this" }));
    expect(screen.queryByText("Connect your GitHub account.")).toBeNull();
    finished.unmount();
    f.mockClear();
    show({ onboardingCompletedAt: "2026-12-25T00:00:00Z" });
    expect(f).not.toHaveBeenCalled();
  });
});
