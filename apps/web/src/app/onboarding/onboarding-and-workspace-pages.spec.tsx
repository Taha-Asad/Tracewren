import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { mockPush, setMockSearchParams } from "../../../vitest.setup";
import OnboardingPage from "@/app/onboarding/page";
import * as totpVerifyModule from "@/lib/totp-verify";

import QRCode from "qrcode";

vi.mock("qrcode", () => ({
  default: {
    toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,MOCKQR"),
  },
}));

vi.mock("@/lib/openpgp-v6", () => ({
  generateOpenPgpV6Keypair: vi.fn().mockImplementation(async ({ name, passphrase }: any) => ({
    publicKeyArmored: `-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nMOCK_${name}\n-----END PGP PUBLIC KEY BLOCK-----`,
    privateKeyArmored: `-----BEGIN PGP PRIVATE KEY BLOCK-----\n\nMOCK_${passphrase}\n-----END PGP PRIVATE KEY BLOCK-----`,
    fingerprint: "a".repeat(64),
    createdAt: "2026-12-20T00:00:00.000Z",
  })),
  runRecoveryKeyDecryptionChallenge: vi.fn().mockImplementation(async ({ privateKeyArmored, passphrase }: any) =>
    privateKeyArmored.includes(`MOCK_${passphrase}`),
  ),
}));

describe("OnboardingPage full 8-step DOM & error coverage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    setMockSearchParams("");
    mockPush.mockReset();
  });

  it("handles unauthenticated 401, network failure, and fallback org without slug/domain", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // 1. 401 -> redirects to /auth/login (lines 216-217)
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 401 }));
    const unauth = renderWithMantine(<OnboardingPage />);
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    unauth.unmount();

    // 2. Network error -> stays on /onboarding with retry screen instead of signing the user out
    fetchSpy.mockRejectedValueOnce(new Error("Network down"));
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          user: { id: "u1", email: "owner@acme.com", fullName: "Alice Owner", mfaEnabled: true },
          memberships: [
            {
              organizationId: "org-retry",
              organizationName: "Retry Org",
              organizationSlug: "retry-org",
              role: "ORG_OWNER",
              domain: "retry.example",
              domainVerified: false,
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const errView = renderWithMantine(<OnboardingPage />);
    expect(await screen.findByText("Setup could not load")).toBeTruthy();
    expect(screen.getByText(/Could not reach the server/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Prove the domain is yours.")).toBeTruthy();
    errView.unmount();

    // 2b. Transient 500 -> shows retry screen and recovers on "Try again"
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ message: "Database waking" }), { status: 503 }));
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          user: { id: "u1", email: "owner@acme.com", fullName: "Alice Owner", mfaEnabled: true },
          memberships: [
            {
              organizationId: "org-503",
              organizationName: "Recovered Org",
              organizationSlug: "recovered-org",
              role: "ORG_OWNER",
              domain: "recovered.example",
              domainVerified: false,
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const serverErrView = renderWithMantine(<OnboardingPage />);
    expect(await screen.findByText("Setup could not load")).toBeTruthy();
    expect(screen.getByText(/Could not load your workspace setup/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Prove the domain is yours.")).toBeTruthy();
    serverErrView.unmount();

    // 3. Authenticated with no ?slug= and no domain on org -> covers lines 229, 241-242, 271 & mfaEnabled=true skip branch (lines 367-371)
    fetchSpy.mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/auth/me")) {
        return new Response(
          JSON.stringify({
            user: { id: "u1", email: "owner@acme.com", fullName: "Alice Owner", mfaEnabled: true },
            memberships: [
              {
                organizationId: "org-fallback",
                organizationName: "Fallback Org",
                organizationSlug: "fallback-org",
                role: "ORG_OWNER",
                domain: null,
                domainVerified: false,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    setMockSearchParams("step=2");
    const mfaSkipView = renderWithMantine(<OnboardingPage />);
    expect(await screen.findByText("Two-step sign-in is on.")).toBeTruthy();
    // Already on: no code is asked for, and the next step opens
    expect(screen.queryByLabelText(/Six-digit code/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("Prove the domain is yours.")).toBeTruthy();
    mfaSkipView.unmount();

    // Also mount with domainVerified: true & mfaEnabled: false on ?step=2 + QR error -> covers lines 245-246, 291-298, 322
    vi.mocked(QRCode.toDataURL).mockRejectedValueOnce(new Error("QR canvas unavailable"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetchSpy.mockImplementationOnce(async () =>
      new Response(
        JSON.stringify({
          user: { id: "u1", email: "owner@acme.com", fullName: "Alice Owner", mfaEnabled: false },
          memberships: [
            {
              organizationId: "org-prever",
              organizationName: "PreVerified Org",
              organizationSlug: "prever-org",
              role: "ORG_OWNER",
              domain: "prever.com",
              domainVerified: true,
            },
          ],
        }),
        { status: 200 },
      ),
    );
    setMockSearchParams("slug=prever-org&step=2");
    const preVerView = renderWithMantine(<OnboardingPage />);
    await waitFor(() => expect(preVerView.container.textContent).toContain("Turn on two-step sign-in."));
    preVerView.unmount();

    // Also mount with no ?step= and no ?slug= to hit line 271 (setActiveStep(1))
    setMockSearchParams("");
    const noSlugView = renderWithMantine(<OnboardingPage />);
    // Workspace and two-step sign-in are done, so setup opens at the domain
    expect(await screen.findByText("Prove the domain is yours.")).toBeTruthy();
    noSlugView.unmount();
  });

  it("walks continuously from Step 1 through Step 8 covering all validations, copies, errors, and activation", async () => {
    const verifySpy = vi.spyOn(totpVerifyModule, "verifyTotpClient");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    let verifyDomainAttempts = 0;
    let activateAttempts = 0;

    fetchSpy.mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/auth/me")) {
        return new Response(
          JSON.stringify({
            user: { id: "u1", email: "owner@acme.com", fullName: "Alice Owner", mfaEnabled: false },
            memberships: [
              {
                organizationId: "11111111-1111-4111-8111-111111111111",
                organizationName: "Acme Cyber",
                organizationSlug: "acme-cyber",
                role: "ORG_OWNER",
                domain: "acme.com",
                domainVerified: false,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes("/api/auth/verify-domain")) {
        verifyDomainAttempts += 1;
        if (verifyDomainAttempts === 1) {
          return new Response(JSON.stringify({ message: "TXT record not found yet" }), { status: 400 });
        }
        return new Response(JSON.stringify({ verified: true, domain: "acme.com" }), { status: 200 });
      }
      if (url.includes("/api/auth/complete-onboarding")) {
        activateAttempts += 1;
        if (activateAttempts === 1) {
          return new Response(JSON.stringify({ message: "Activation transient error" }), { status: 500 });
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    setMockSearchParams("slug=acme-cyber&step=1");
    const { unmount } = renderWithMantine(<OnboardingPage />);
    const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
    const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const heading = (name: string) => screen.findByRole("heading", { name });
    const alert = async (text: string) => expect((await screen.findByRole("alert")).textContent).toContain(text);

    // Step 1 states the facts the server already holds; nothing editable that would not be saved.
    await heading("This is your workspace.");
    expect(screen.getByText("Acme Cyber")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    press("Continue");

    // Step 2: back and forth, then short, wrong and right codes
    await heading("Turn on two-step sign-in.");
    press("Back");
    await heading("This is your workspace.");
    press("Continue");
    await heading("Turn on two-step sign-in.");
    type(/Six-digit code/, "12");
    press("Check the code");
    await alert("Enter the 6-digit code");
    type(/Six-digit code/, "000000");
    verifySpy.mockResolvedValueOnce(false);
    press("Check the code");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Invalid authenticator code"));
    type(/Six-digit code/, "123456");
    verifySpy.mockResolvedValueOnce(true);
    press("Check the code");

    // Step 3: a step already reached can be opened from the progress line; the first check fails, the second passes
    await heading("Prove the domain is yours.");
    press("Back");
    await heading("Two-step sign-in is on.");
    press(/^Step 3/);
    await heading("Prove the domain is yours.");
    press("Check the record");
    expect(await screen.findByText(/TXT record not found yet/)).toBeTruthy();
    press("Check the record");

    // Step 4: short, mismatched, then a real key
    await heading("Make the key that opens reports.");
    press("Back");
    await heading("acme.com is yours.");
    press("Continue");
    await heading("Make the key that opens reports.");
    type(/^Key passphrase/, "short");
    type(/Repeat key passphrase/, "short");
    press("Create my key");
    await alert("at least 12 characters");
    type(/^Key passphrase/, "StrongPass123!");
    type(/Repeat key passphrase/, "Different123!");
    press("Create my key");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("do not match"));
    type(/Repeat key passphrase/, "StrongPass123!");
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ id: "k-1", fingerprint: "a".repeat(64) }), { status: 201 }));
    press("Create my key");
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledWith("/api/v1/keys", expect.objectContaining({ method: "POST" })));
    expect(fetchSpy.mock.calls.some((c) => String(c[0]).includes("/api/v1/keys/me"))).toBe(false);
    const keyCall = fetchSpy.mock.calls.find((c) => String(c[0]) === "/api/v1/keys");
    expect(String(keyCall?.[1]?.body)).not.toMatch(/PRIVATE KEY|StrongPass123!/);

    // Step 5: recovery key rules, then the test that proves it opens
    await heading("Save the recovery key.");
    type(/^Recovery passphrase/, "short");
    type(/Repeat recovery passphrase/, "short");
    press("Download recovery key");
    await alert("at least 12 characters");
    type(/^Recovery passphrase/, "MasterRecovery123!");
    type(/Repeat recovery passphrase/, "Mismatch123!");
    press("Download recovery key");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("do not match"));
    type(/^Recovery passphrase/, "StrongPass123!");
    type(/Repeat recovery passphrase/, "StrongPass123!");
    press("Download recovery key");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/different|not your key passphrase|differ/i));
    type(/^Recovery passphrase/, "MasterRecovery123!");
    type(/Repeat recovery passphrase/, "MasterRecovery123!");
    press("Download recovery key");
    await heading("Now check that it opens.");
    press("Test the key");
    await alert("Enter the recovery passphrase to test the key");
    type(/Type the recovery passphrase again/, "WrongPass");
    press("Test the key");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("does not open the recovery key"));
    type(/Type the recovery passphrase again/, "MasterRecovery123!");
    press("Test the key");

    // Step 6, 7 (GitHub, left for later) and 8: activation fails once, then opens the workspace
    await heading("You can open reports. Who else should?");
    press("Back");
    await heading("The recovery key works.");
    press("Continue");
    await heading("You can open reports. Who else should?");
    press("Continue");
    await heading("Connect your main GitHub account.");
    expect(await screen.findByLabelText(/^Repository/)).toBeTruthy();
    press("Do this later");
    await heading("Ready to open your program.");
    // Setup opens the workspace it was for, not the one that was open before.
    expect(window.localStorage.getItem("bbt_active_org_u1")).toBe("11111111-1111-4111-8111-111111111111");
    type(/^Program name/, "Acme Disclosure");
    type(/^Contact email/, "not-an-email");
    press("Open my program");
    await alert("not a valid email");
    type(/^Contact email/, "security@acme.com");
    type(/^They may test/, "app.acme.com\n\n api.acme.com \napp.acme.com");
    press("Open my program");
    await alert("Activation transient error");
    press("Open my program");
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/workspace"), { timeout: 3000 });
    const opened = fetchSpy.mock.calls.filter(([u]) => String(u).includes("complete-onboarding")).at(-1);
    expect(JSON.parse(String(opened?.[1]?.body))).toMatchObject({ programName: "Acme Disclosure", contactEmail: "security@acme.com", inScope: ["app.acme.com", "api.acme.com"] });
    unmount();
  }, 60_000);
});
