import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { ProgramSecurityTxtPanel } from "./ProgramSecurityTxtPanel";
import { SecurityTxtSignModal } from "./SecurityTxtSignModal";
import { SecurityTxtVerificationCard } from "@/components/programs/SecurityTxtVerificationCard";
import { ProgramAcknowledgments } from "@/components/programs/ProgramAcknowledgments";

const signMock = vi.fn();
const verifyMock = vi.fn();
const recoveryMock = vi.fn<(armored: string) => Promise<boolean>>(async () => false);
vi.mock("@/lib/security-txt", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/security-txt")>();
  return {
    ...actual,
    signSecurityTxtManifest: (...args: unknown[]) => signMock(...args),
    isRecoveryKey: (armored: string) => recoveryMock(armored),
    verifySecurityTxtInBrowser: (...args: unknown[]) => verifyMock(...args),
  };
});

const ORG = "11111111-1111-4111-8111-111111111111";
const PROGRAM = "33333333-3333-4333-8333-333333333333";
const FP = "ab".repeat(32);
const PRIVATE_KEY = "-----BEGIN PGP PRIVATE KEY BLOCK-----\n\nxcMG...\n-----END PGP PRIVATE KEY BLOCK-----";
const PASSPHRASE = "owner-secret-passphrase";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  signMock.mockReset();
  verifyMock.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ProgramSecurityTxtPanel", () => {
  it("offers the owner a Sign action when nothing is published yet", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ programId: PROGRAM, slug: "acme", visibility: "PUBLIC", published: false, status: "NOT_PUBLISHED" }));
    renderWithMantine(<ProgramSecurityTxtPanel orgId={ORG} programId={PROGRAM} programSlug="acme" visibility="PUBLIC" canSign />);
    expect(await screen.findByText(/cannot verify this program's contact details/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign" })).toBeInTheDocument();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/v1/programs/${PROGRAM}/security-txt`);
    expect((init as RequestInit).headers).toMatchObject({ "x-organization-id": ORG });
  });

  it("warns 30 days ahead and hides signing from non-owners", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        programId: PROGRAM, slug: "acme", visibility: "PUBLIC", published: true, status: "EXPIRING_SOON", daysRemaining: 12,
        signerFingerprint: FP, signedAt: "2026-01-01T00:00:00.000Z", expiresAt: "2027-01-01T00:00:00.000Z", signedManifest: "signed",
      }),
    );
    renderWithMantine(<ProgramSecurityTxtPanel orgId={ORG} programId={PROGRAM} programSlug="acme" visibility="PUBLIC" canSign={false} />);
    expect(await screen.findByText(/expires in 12 days/)).toBeInTheDocument();
    expect(screen.getByText("Expires soon")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /sign/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /download/i })).toBeInTheDocument();
  });

  it("does not query or offer signing for invite-only programs", () => {
    renderWithMantine(<ProgramSecurityTxtPanel orgId={ORG} programId={PROGRAM} programSlug="acme" visibility="INVITE_ONLY" canSign />);
    expect(screen.getByText(/public programs only/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("SecurityTxtSignModal", () => {
  it("signs locally, steps up, publishes, and never sends the private key or passphrase", async () => {
    const manifest = "Contact: https://bbt.example/programs/acme\nExpires: 2027-12-20T00:00:00.000Z\n";
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ programId: PROGRAM, slug: "acme", expiresAt: "2027-12-20T00:00:00.000Z", manifest }))
      .mockResolvedValueOnce(jsonResponse({ success: true }))
      .mockResolvedValueOnce(jsonResponse({ programId: PROGRAM, published: true, status: "VALID" }));
    signMock.mockResolvedValue({ signedManifest: "-----BEGIN PGP SIGNED MESSAGE-----\n\nsigned\n-----END PGP SIGNATURE-----", signerFingerprint: FP });
    const onPublished = vi.fn();

    renderWithMantine(
      <SecurityTxtSignModal opened onClose={() => {}} orgId={ORG} programId={PROGRAM} programSlug="acme" onPublished={onPublished} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Build draft" }));
    expect(await screen.findByTestId("security-txt-draft")).toHaveTextContent("Contact: https://bbt.example/programs/acme");

    const file = new File([JSON.stringify({ armored_private_key: PRIVATE_KEY })], ".bbt-user-keys.json", { type: "application/json" });
    fireEvent.change(screen.getByLabelText(/Load your .bbt-user-keys.json/), { target: { files: [file] } });
    await screen.findByText(".bbt-user-keys.json");
    fireEvent.change(screen.getByLabelText("Key passphrase"), { target: { value: PASSPHRASE } });
    fireEvent.change(screen.getByLabelText("Authenticator code"), { target: { value: "123456" } });
    await waitFor(() => expect(screen.getByRole("button", { name: /Sign in browser and publish/ })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /Sign in browser and publish/ }));

    await waitFor(() => expect(onPublished).toHaveBeenCalled());
    expect(signMock).toHaveBeenCalledWith({ manifest, privateKeyArmored: PRIVATE_KEY, passphrase: PASSPHRASE });

    const urls = fetchMock.mock.calls.map((c) => c[0]);
    expect(urls).toEqual([
      `/api/v1/programs/${PROGRAM}/security-txt/draft`,
      "/api/auth/mfa/step-up",
      `/api/v1/programs/${PROGRAM}/security-txt`,
    ]);
    expect(JSON.parse(String((fetchMock.mock.calls[1][1] as RequestInit).body))).toEqual({ totpCode: "123456" });
    expect(JSON.parse(String((fetchMock.mock.calls[2][1] as RequestInit).body)).signedManifest).toContain("BEGIN PGP SIGNED MESSAGE");
    for (const [, init] of fetchMock.mock.calls) {
      const body = String((init as RequestInit | undefined)?.body ?? "");
      expect(body).not.toContain("PRIVATE KEY");
      expect(body).not.toContain(PASSPHRASE);
    }
  });

  it("shows the server's reason when publishing is refused", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ programId: PROGRAM, slug: "acme", expiresAt: "2027-12-20T00:00:00.000Z", manifest: "Contact: x\n" }))
      .mockResolvedValueOnce(jsonResponse({ success: true }))
      .mockResolvedValueOnce(jsonResponse({ message: "Manifest signature does not verify against your registered signing key." }, 401));
    signMock.mockResolvedValue({ signedManifest: "-----BEGIN PGP SIGNED MESSAGE-----", signerFingerprint: FP });
    renderWithMantine(<SecurityTxtSignModal opened onClose={() => {}} orgId={ORG} programId={PROGRAM} programSlug="acme" onPublished={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Build draft" }));
    await screen.findByTestId("security-txt-draft");
    fireEvent.change(screen.getByLabelText(/Load your .bbt-user-keys.json/), { target: { files: [new File([PRIVATE_KEY], "key.asc")] } });
    await screen.findByText("key.asc");
    fireEvent.change(screen.getByLabelText("Key passphrase"), { target: { value: PASSPHRASE } });
    fireEvent.change(screen.getByLabelText("Authenticator code"), { target: { value: "654321" } });
    await waitFor(() => expect(screen.getByRole("button", { name: /Sign in browser and publish/ })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /Sign in browser and publish/ }));
    expect(await screen.findByText(/does not verify against your registered signing key/)).toBeInTheDocument();
  });

  it("names the problem at the file, before asking for a passphrase", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ programId: PROGRAM, slug: "acme", expiresAt: "2027-12-20T00:00:00.000Z", manifest: "Contact: x\n" }));
    renderWithMantine(<SecurityTxtSignModal opened onClose={() => {}} orgId={ORG} programId={PROGRAM} programSlug="acme" onPublished={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Build draft" }));
    await screen.findByTestId("security-txt-draft");
    const input = screen.getByLabelText(/Load your .bbt-user-keys.json/);
    fireEvent.change(input, { target: { files: [new File(["shopping list"], "notes.txt")] } });
    expect(await screen.findByText(/There is no private key in this/)).toBeInTheDocument();

    recoveryMock.mockResolvedValueOnce(true);
    fireEvent.change(input, { target: { files: [new File([PRIVATE_KEY], "org-recovery-key.asc")] } });
    expect(await screen.findByText(/recovery key. Choose your own key/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove org-recovery-key.asc" }));
    expect(screen.queryByText(/recovery key. Choose your own key/)).not.toBeInTheDocument();
  });
});

describe("SecurityTxtVerificationCard (public program page)", () => {
  const record = {
    slug: "acme", organizationName: "Acme", organizationDomain: "acme.example", domainVerified: true,
    signedManifest: "-----BEGIN PGP SIGNED MESSAGE-----", signerFingerprint: FP, signerPublicKeyArmor: "-----BEGIN PGP PUBLIC KEY BLOCK-----",
    signedAt: "2026-12-20T00:00:00.000Z", expiresAt: "2027-12-20T00:00:00.000Z", status: "VALID", crossCheckUrl: "https://acme.example/.well-known/security.txt",
  };

  it("explains when no signed manifest exists", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }));
    renderWithMantine(<SecurityTxtVerificationCard slug="acme" />);
    expect(await screen.findByText(/has not published a signed security.txt yet/)).toBeInTheDocument();
  });

  it("shows the fingerprint and cross-check link, and runs verification in the browser", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(record));
    verifyMock.mockResolvedValue({ trusted: true, signatureValid: true, fingerprintMatches: true, canonicalMatches: true, notExpired: true, computedFingerprint: FP, expiresAt: record.expiresAt, error: null });
    renderWithMantine(<SecurityTxtVerificationCard slug="acme" />);
    expect(await screen.findByText(/^ABAB ABAB/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: record.crossCheckUrl })).toHaveAttribute("href", record.crossCheckUrl);
    fireEvent.click(screen.getByRole("button", { name: /Verify in my browser/ }));
    expect(await screen.findByText("Verified in your browser")).toBeInTheDocument();
    expect(verifyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        advertisedFingerprint: FP,
        expectedCanonicalUrl: `${window.location.origin}/api/v1/programs/acme/security.txt`,
      }),
    );
  });

  it("reports a failed browser verification", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ...record, crossCheckUrl: null, domainVerified: false }));
    verifyMock.mockResolvedValue({ trusted: false, signatureValid: false, fingerprintMatches: true, canonicalMatches: true, notExpired: true, computedFingerprint: FP, expiresAt: null, error: "Signed digest did not match" });
    renderWithMantine(<SecurityTxtVerificationCard slug="acme" />);
    expect(await screen.findByText(/has not verified a domain/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Verify in my browser/ }));
    expect(await screen.findByText("Verification failed")).toBeInTheDocument();
    expect(screen.getByText("Signed digest did not match")).toBeInTheDocument();
  });
});

describe("ProgramAcknowledgments (security.txt Acknowledgments target)", () => {
  it("renders the #acknowledgments anchor with an honest empty state", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]", { status: 200 }));
    renderWithMantine(<ProgramAcknowledgments slug="acme" organizationName="Acme" />);
    const section = screen.getByTestId("program-acknowledgments");
    expect(section).toHaveAttribute("id", "acknowledgments");
    await waitFor(() => expect(section).toHaveTextContent("No one has been listed yet."));
  });

  it("lists the people a program agreed to thank, and says when the list is missing", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify([{ name: "nightowl", acknowledgedAt: "2026-12-20T00:00:00Z" }]), { status: 200 }));
    const view = renderWithMantine(<ProgramAcknowledgments slug="acme" organizationName="Acme" />);
    expect(await screen.findByRole("button", { name: "nightowl" })).toBeInTheDocument();
    expect(String(spy.mock.calls[0][0])).toBe("/api/v1/public/programs/acme/acknowledgments");
    view.unmount();
    spy.mockResolvedValueOnce(new Response("{}", { status: 500 }));
    renderWithMantine(<ProgramAcknowledgments slug="acme" organizationName="Acme" />);
    expect(await screen.findByText("The list could not be loaded.")).toBeInTheDocument();
  });

  it("draws the graph: a square answers when pointed at, and older years can be opened", async () => {
    const now = Date.now(), old = new Date().getFullYear() - 3;
    const rows = [...Array.from({ length: 8 }, (_, i) => ({ name: `finder${i}`, acknowledgedAt: new Date(now).toISOString() })), { name: "veteran", acknowledgedAt: `${old}-06-15T12:00:00Z` }];
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify(rows), { status: 200 }));
    const { container } = renderWithMantine(<ProgramAcknowledgments slug="acme" organizationName="Acme" />);
    expect(await screen.findByRole("heading", { name: "8 acknowledgments in the last 12 months" })).toBeInTheDocument();
    fireEvent.pointerOver(container.querySelector("[data-newest]")!);
    expect(screen.getByText(/finder0, finder1/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: String(old) }));
    expect(screen.getByRole("heading", { name: `1 acknowledgment in ${old}` })).toBeInTheDocument();
  });

  it("ranks the people thanked most, names everybody once, and shows a date only when asked", async () => {
    const at = (day: number) => `2026-11-${String(day).padStart(2, "0")}T12:00:00Z`;
    const rows = [["Ana", 1], ["ana ", 9], ["Ben", 5], ["Cy", 7], ["Ben", 3], ...Array.from({ length: 25 }, (_, i) => [`late${i}`, 2])].map(([name, day]) => ({ name, acknowledgedAt: at(day as number) }));
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify(rows), { status: 200 }));
    renderWithMantine(<ProgramAcknowledgments slug="acme" organizationName="Acme" report="/programs/acme/report" />);
    const places = (await screen.findByRole("heading", { name: "Top contributors" })).parentElement!.querySelectorAll("li");
    expect([...places].map((li) => li.textContent)).toEqual(["Place 1ana2 fixes", "Place 1Ben2 fixes", "Place 3Cy1 fix", "Place 3late01 fix", "Place 3late11 fix"]);
    expect(screen.queryByRole("button", { name: "late24" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all 28" }));
    expect(screen.getByRole("button", { name: "late24" })).toBeInTheDocument();

    expect(screen.queryByText("9 November 2026")).not.toBeInTheDocument();
    const ana = screen.getByRole("button", { name: "ana" });
    fireEvent.click(ana);
    expect(await screen.findByText("9 November 2026")).toBeInTheDocument();
    expect(screen.getByText("1 November 2026")).toBeInTheDocument();
    fireEvent.keyDown(ana, { key: "Escape" });
    await waitFor(() => expect(screen.queryByText("9 November 2026")).not.toBeInTheDocument());
    // On a phone the second tap closes it again.
    const tap = () => { fireEvent.pointerDown(ana, { pointerType: "touch" }); fireEvent.focus(ana); fireEvent.click(ana); };
    tap();
    expect(await screen.findByText("9 November 2026")).toBeInTheDocument();
    tap();
    await waitFor(() => expect(screen.queryByText("9 November 2026")).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Report a problem" })).toHaveAttribute("href", "/programs/acme/report");
  });
});
