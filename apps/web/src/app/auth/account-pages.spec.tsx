import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { setMockParams, setMockSearchParams } from "../../../vitest.setup";
import ResetPasswordPage from "@/app/auth/reset-password/page";
import RegisterPage from "@/app/auth/register/page";
import ReportPage from "@/app/programs/[slug]/report/page";
import * as openpgp from "@/lib/openpgp-v6";

vi.mock("@/lib/openpgp-v6", () => ({
  parseProgramKeyringArmor: vi.fn().mockReturnValue({ publicKeys: ["PROGRAM_KEY"], recipientSetVersion: 2 }),
  generateOpenPgpV6Keypair: vi.fn().mockResolvedValue({
    publicKeyArmored: "RESEARCHER_PUBLIC",
    privateKeyArmored: "RESEARCHER_PRIVATE",
    fingerprint: "a".repeat(64),
    createdAt: "2026-12-21T00:00:00.000Z",
  }),
  encryptForRecipients: vi.fn().mockResolvedValue({ armored: "CIPHER", seipdv2BodySha256: "b".repeat(64) }),
  decryptGuestCredentialsArmored: vi.fn(),
  createGuestRecoveryPackage: vi.fn(),
}));
vi.mock("@/lib/settings-api", () => ({ downloadTextFile: vi.fn() }));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("SCR-09 account pages", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    setMockSearchParams("");
  });

  it("asks for a reset link and shows the same confirmation for any address", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ accepted: true }, 202));
    renderWithMantine(<ResetPasswordPage />);
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Email/), { target: { value: "alex@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByText(/If an account uses alex@example.com/)).toBeTruthy();
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({ email: "alex@example.com" });
  });

  it("sets a new password with the token from the link and says every device was signed out", async () => {
    const token = "c".repeat(64);
    setMockSearchParams(`token=${token}`);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(json({ success: true }));
    renderWithMantine(<ResetPasswordPage />);
    fireEvent.change(screen.getByLabelText(/^New password/), { target: { value: "a-long-new-password" } });
    fireEvent.change(screen.getByLabelText(/Confirm new password/), { target: { value: "a-different-one-here" } });
    fireEvent.click(screen.getByRole("button", { name: "Set new password" }));
    expect(await screen.findByText("The two passwords do not match.")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Confirm new password/), { target: { value: "a-long-new-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Set new password" }));
    expect(await screen.findByText(/Every device that was signed in has been signed out/)).toBeTruthy();
    expect(String(fetchSpy.mock.calls[0][0])).toBe("/api/auth/password-reset/confirm");
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({ token, newPassword: "a-long-new-password" });
  });

  it("refuses a malformed link without calling the server", () => {
    setMockSearchParams("token=not-a-token");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    renderWithMantine(<ResetPasswordPage />);
    expect(screen.getByText(/This reset link is not valid/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send reset link" })).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("registers a researcher with only the public key and keeps the key passphrase apart from the password", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => String(url).endsWith("/legal") ? json({ terms: "2026-12", privacy: null }) : json({ success: true, user: { id: "u-1", email: "alex@example.com", fullName: null } }, 201));
    const signUps = () => fetchSpy.mock.calls.filter(([u]) => String(u) === "/api/auth/register");
    renderWithMantine(<RegisterPage />);
    const consent = await screen.findByRole("checkbox", { name: /Terms of Use/ });
    expect(screen.queryByText(/Privacy Policy/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: "alex@example.com" } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: "same-secret-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Read and accept the documents to continue.")).toBeTruthy();
    fireEvent.click(consent);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Step 2 of 2: Encryption key")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Key passphrase/), { target: { value: "same-secret-123" } });
    fireEvent.change(screen.getByLabelText(/Confirm key passphrase/), { target: { value: "same-secret-123" } });
    fireEvent.click(screen.getByRole("button", { name: /^Create account$/ }));
    expect(await screen.findByText(/differs from your password/)).toBeTruthy();
    expect(signUps()).toHaveLength(0);

    fireEvent.change(screen.getByLabelText(/^Key passphrase/), { target: { value: "key-passphrase-456" } });
    fireEvent.change(screen.getByLabelText(/Confirm key passphrase/), { target: { value: "key-passphrase-456" } });
    fireEvent.click(screen.getByRole("button", { name: /^Create account$/ }));
    expect(await screen.findByText("Account created")).toBeTruthy();
    const body = JSON.parse(String(signUps()[0][1]?.body));
    expect(body.acceptedTermsVersion).toBe("2026-12");
    expect(body).not.toHaveProperty("acceptedPrivacyVersion");
    expect(body).toMatchObject({ email: "alex@example.com", publicKeyArmor: "RESEARCHER_PUBLIC", fingerprint: "a".repeat(64) });
    expect(JSON.stringify(body)).not.toContain("RESEARCHER_PRIVATE");
    expect(JSON.stringify(body)).not.toContain("key-passphrase-456");
  });
});

describe("signed-in researcher submission (UC-01 Branch A)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("encrypts to the registered key, sends no guest key and asks for no recovery passphrase", async () => {
    vi.mocked(openpgp.generateOpenPgpV6Keypair).mockClear();
    vi.mocked(openpgp.encryptForRecipients).mockClear();
    setMockParams({ slug: "acme-core" });
    let submitted: Record<string, unknown> | null = null;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/v1/public/programs/acme-core")) {
        return json({ id: "p1", organizationId: "org-1", name: "Acme Core VDP", slug: "acme-core", visibility: "PUBLIC", policyMarkdown: "# P", organization: { id: "org-1", name: "Acme", slug: "acme" } });
      }
      if (url === "/api/auth/me") return json({ user: { email: "alex@example.com" } });
      if (url === "/api/v1/keys") return json([{ isActive: true, publicKeyArmor: "MY_KEY", fingerprint: "d".repeat(64), createdAt: "2026-12-21T00:00:00Z" }]);
      if (url.includes("/pgp-key.asc")) return new Response("keyring", { status: 200 });
      if (url.includes("/api/v1/submission-sessions")) return json({ sessionToken: "s".repeat(64), recipientSetVersion: 2 }, 201);
      if (url.includes("/api/reports/submit")) {
        submitted = JSON.parse(String(init?.body));
        return json({ success: true, report: { id: "ACME-02" } }, 201);
      }
      return json({}, 404);
    });
    renderWithMantine(<ReportPage />);
    expect(await screen.findByText(/alex@example\.com/)).toBeTruthy();
    expect(screen.queryByLabelText(/Recovery passphrase/i)).toBeNull();

    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "IDOR on export" } });
    fireEvent.change(screen.getByLabelText(/What happens, and how to repeat it/), { target: { value: "GET /export?id=2" } });
    fireEvent.change(screen.getByRole("combobox", { name: /Affected system/ }), { target: { value: "app.acme.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Seal and send" }));
    await waitFor(() => expect(submitted).not.toBeNull());
    expect(submitted).not.toHaveProperty("guestPublicKey");
    expect(vi.mocked(openpgp.generateOpenPgpV6Keypair)).not.toHaveBeenCalled();
    expect(vi.mocked(openpgp.encryptForRecipients).mock.calls[0][0].recipientPublicKeysArmored).toEqual(["PROGRAM_KEY", "MY_KEY"]);
    expect(await screen.findByText(/ACME-02/)).toBeTruthy();
  });
});
