import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { setMockParams } from "../../../vitest.setup";
import { listEncryptedKeys } from "@/lib/key-vault";
import HunterReportPage from "./reports/[id]/page";
import HunterReportsPage from "./reports/page";

const sealed = (name: string) => `-----BEGIN PGP MESSAGE-----\n${name}\n-----END PGP MESSAGE-----`;
const TEXTS: Record<string, string> = { TITLE_1: "SSRF in Webhook Tester", BODY_1: "Impact: <script>alert(1)</script> **high**", MSG_1: "Can you test it again?", REASON_1: "Not in scope." };

vi.mock("@/lib/key-vault", () => ({ listEncryptedKeys: vi.fn(async () => []), saveEncryptedKey: vi.fn() }));
vi.mock("@/lib/openpgp-v6", () => ({
  isArmoredPgpMessage: (v?: string | null) => Boolean(v?.startsWith("-----BEGIN PGP MESSAGE-----")),
  unlockPrivateKeyArmored: vi.fn(async ({ passphrase }: { passphrase: string }) => {
    if (passphrase !== "ResearcherPassphrase123!") throw new Error("Incorrect key passphrase");
    return { unlockedArmored: "UNLOCKED", fingerprint: "f".repeat(64) };
  }),
  decryptArmoredOpenPgpText: vi.fn(async ({ armoredMessage }: { armoredMessage: string }) => TEXTS[armoredMessage.split("\n")[1]] ?? "?"),
  parseProgramKeyringArmor: () => ({ publicKeys: ["TEAM_KEY"], recipientSetVersion: 3 }),
  encryptForRecipients: vi.fn(async () => ({ armored: "SEALED", seipdv2BodySha256: "d".repeat(64) })),
  computeUtf8Sha256Hex: vi.fn(async () => "e".repeat(64)),
}));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const row = { id: "rep-1", displayId: "ACME-01", programSlug: "acme-web", programName: "Acme Web", state: "TRIAGING", stateVersion: 2, operationalLabel: "SSRF", cvssScore: 8.6, titleCiphertext: sealed("TITLE_1"), encryptedPayload: sealed("BODY_1"), createdAt: "2026-12-21T10:00:00.000Z" };
const report = (over = {}) => ({ ...row, program: { slug: "acme-web", name: "Acme Web" }, guestPublicKey: "MY_KEY", messages: [], remediations: [], cvssHistory: [], updatedAt: "2026-12-21T10:00:00.000Z", ...over });

function serve(routes: Record<string, () => Response>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const key = `${init?.method ?? "GET"} ${String(input).split("?")[0]}`;
    if (routes[key]) return routes[key]();
    if (key === "GET /api/auth/me") return json({ user: { id: "u-1", email: "r@example.com" }, memberships: [] });
    if (key === "GET /api/v1/notifications/inbox") return json({ items: [], hasMore: false, unread: 2 });
    if (key.endsWith("/attachments")) return json([]);
    if (key.endsWith("/keyring")) return new Response("keyring");
    return json({ message: "unexpected" }, 404);
  });
}
async function unlock() {
  await waitFor(() => expect(screen.getByText("Your key is in this browser.")).toBeTruthy());
  fireEvent.change(screen.getByLabelText("Key passphrase"), { target: { value: "ResearcherPassphrase123!" } });
  fireEvent.submit(screen.getByLabelText("Key passphrase").closest("form")!);
}
const keyInBrowser = () => vi.mocked(listEncryptedKeys).mockResolvedValue([{ fingerprint: "f".repeat(64), userId: "u-1", label: "", publicKeyArmored: "", privateKeyArmored: "LOCKED", createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z" }]);

afterEach(() => vi.restoreAllMocks());

describe("researcher's list (/hunter/reports, FR-1.3)", () => {
  it("asks a visitor to sign in and brings them back", async () => {
    serve({ "GET /api/v1/hunter/reports": () => json({}, 401) });
    renderWithMantine(<HunterReportsPage />);
    expect(await screen.findByText("Sign in with your researcher account.")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Sign in" }).some((a) => a.getAttribute("href") === "/auth/login?next=/hunter/reports")).toBe(true);
  });

  it("lists reports and private programs, and opens the titles with the key in this browser", async () => {
    keyInBrowser();
    serve({ "GET /api/v1/hunter/reports": () => json([row]), "GET /api/v1/hunter/programs": () => json([{ id: "p-9", name: "Quiet", slug: "quiet", organization: { name: "Acme" } }]) });
    renderWithMantine(<HunterReportsPage />);
    const link = await screen.findByTestId("hunter-report-rep-1");
    expect(link.getAttribute("href")).toBe("/hunter/reports/rep-1");
    expect(link.textContent).toContain("8.6");
    expect(link.textContent).not.toContain("SSRF in Webhook Tester");
    expect(screen.getByText("Quiet")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Notifications, 2 unread" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await unlock();
    await waitFor(() => expect(link.textContent).toContain("SSRF in Webhook Tester"));
  });
});

describe("one report from an account (G-01)", () => {
  it("reads it, then answers with sealed text and the version it saw", async () => {
    keyInBrowser();
    setMockParams({ id: "rep-1" });
    const f = serve({
      "GET /api/v1/hunter/reports/rep-1": () => json(report({ state: "NEED_MORE_INFO", messages: [{ id: "m1", lane: "RESEARCHER_ORG", senderActorType: "DEFENDER", encryptedBody: sealed("MSG_1"), createdAt: "2026-12-21T11:00:00Z" }] })),
      "POST /api/v1/hunter/reports/rep-1/actions": () => json({ success: true }),
    });
    const { container } = renderWithMantine(<HunterReportPage />);
    await unlock();
    expect(await screen.findByText("Can you test it again?")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "SSRF in Webhook Tester" })).toBeTruthy();
    expect(container.querySelectorAll("script")).toHaveLength(0);

    fireEvent.change(screen.getByLabelText("Your answer"), { target: { value: "Yes, it still answers." } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Sent and sealed.")).toBeTruthy();
    const call = f.mock.calls.find(([u]) => String(u).endsWith("/actions"))!;
    expect(JSON.parse(String(call[1]?.body))).toEqual({ action: "POST_COMMENT", stateVersion: 2, encryptedBody: "SEALED" });
    expect(f.mock.calls.some(([u]) => String(u) === "/api/v1/hunter/reports/rep-1/keyring")).toBe(true);
  });

  it("keeps what was typed when the server refuses it", async () => {
    keyInBrowser();
    setMockParams({ id: "rep-1" });
    serve({ "GET /api/v1/hunter/reports/rep-1": () => json(report()), "POST /api/v1/hunter/reports/rep-1/actions": () => json({ message: "The report changed. Reload it." }, 409) });
    renderWithMantine(<HunterReportPage />);
    await unlock();
    await screen.findByRole("heading", { name: "SSRF in Webhook Tester" });
    fireEvent.change(screen.getByLabelText("Write to the team"), { target: { value: "More detail" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/The report changed/)).toBeTruthy();
    expect((screen.getByLabelText("Write to the team") as HTMLTextAreaElement).value).toBe("More detail");
  });

  it("sends a retest for the attempt on screen, and shows why a closed report was closed", async () => {
    keyInBrowser();
    setMockParams({ id: "rep-1" });
    const f = serve({
      "GET /api/v1/hunter/reports/rep-1": () => json(report({ state: "RETEST_PENDING", remediations: [{ id: "fix-2", attemptNo: 2, status: "DEPLOYED", deployedVersion: "v2" }, { id: "fix-1", attemptNo: 1, status: "FAILED" }] })),
      "POST /api/v1/hunter/reports/rep-1/actions": () => json({ success: true }),
    });
    const view = renderWithMantine(<HunterReportPage />);
    await unlock();
    fireEvent.click(await screen.findByRole("radio", { name: /It is fixed/ }));
    fireEvent.change(screen.getByLabelText(/What did you see/), { target: { value: "404 now" } });
    fireEvent.click(screen.getByRole("button", { name: "Seal and send" }));
    await screen.findByText(/recorded as verified by you/);
    expect(JSON.parse(String(f.mock.calls.find(([u]) => String(u).endsWith("/actions"))![1]?.body))).toMatchObject({ action: "VERIFIED_RESEARCHER", remediationRecordId: "fix-2" });
    view.unmount();

    serve({ "GET /api/v1/hunter/reports/rep-1": () => json(report({ state: "REJECTED_INVALID", rejectionReasonCiphertext: sealed("REASON_1") })) });
    renderWithMantine(<HunterReportPage />);
    await unlock();
    expect(await screen.findByText("Not in scope.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add a file" })).toBeNull();
  });

  it("does not confirm that somebody else's report exists", async () => {
    setMockParams({ id: "rep-x" });
    serve({});
    renderWithMantine(<HunterReportPage />);
    expect(await screen.findByText("This report is not in your account.")).toBeTruthy();
  });
});
