import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { setMockParams } from "../../../vitest.setup";
import { AuthFrame } from "@/components/auth/AuthFrame";
import LoginPage from "@/app/auth/login/page";
import NewWorkspacePage from "@/app/workspace/new/page";
import ProgramsPage from "@/app/programs/page";
import ProgramDetailPage from "@/app/programs/[slug]/page";
import ReportPage from "@/app/programs/[slug]/report/page";
import { TurnstileWidget } from "@/components/intake/TurnstileWidget";

vi.mock("@/lib/openpgp-v6", () => ({
  parseProgramKeyringArmor: vi.fn().mockReturnValue({
    publicKeys: ["-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nMOCK_REC\n-----END PGP PUBLIC KEY BLOCK-----"],
    recipientSetVersion: 2,
  }),
  generateOpenPgpV6Keypair: vi.fn().mockResolvedValue({
    publicKeyArmored: "-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nMOCK_GUEST\n-----END PGP PUBLIC KEY BLOCK-----",
    privateKeyArmored: "-----BEGIN PGP PRIVATE KEY BLOCK-----\n\nMOCK_GUEST_PRIV\n-----END PGP PRIVATE KEY BLOCK-----",
    fingerprint: "a".repeat(64),
    createdAt: "2026-12-20T00:00:00.000Z",
  }),
  encryptForRecipients: vi.fn().mockResolvedValue({
    armored: "-----BEGIN PGP MESSAGE-----\n\nMOCK_CIPHER\n-----END PGP MESSAGE-----",
    seipdv2BodySha256: "b".repeat(64),
  }),
  decryptGuestCredentialsArmored: vi.fn().mockResolvedValue({
    report_id: "ACME-01",
    guest_actor_id: "guest-actor-1",
    access_token: "c".repeat(64),
  }),
  createGuestRecoveryPackage: vi.fn().mockResolvedValue({
    version: 1,
    format: "openpgp-symenc-seipdv2",
    report_id: "ACME-01",
    guest_actor_id: "guest-actor-1",
    key_fingerprint: "a".repeat(64),
    encrypted_recovery_bundle: "-----BEGIN PGP MESSAGE-----\n\nMOCK_REC_PKG\n-----END PGP MESSAGE-----",
  }),
}));
import * as totpVerifyModule from "@/lib/totp-verify";

vi.mock("qrcode", () => ({
  default: {
    toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,MOCKQR"),
  },
}));

describe("Auth pages, OAuth/AuthShell & Public Programs pages DOM coverage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("AuthFrame shows its title, its form and its way out", () => {
    renderWithMantine(<AuthFrame title="Welcome back." subtitle="Sign in" footer={<span>Footer</span>}><div>Card Body</div></AuthFrame>);
    expect(screen.getByRole("heading", { name: "Welcome back." })).toBeTruthy();
    expect(screen.getByText("Card Body")).toBeTruthy();
    expect(screen.getByText("Footer")).toBeTruthy();
  });

  it("covers LoginPage validation, MFA challenge, API error, network throw, and success", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { container, unmount } = renderWithMantine(<LoginPage />);

    const form = container.querySelector("form")!;
    // Missing credentials validation
    fireEvent.submit(form);

    // Fill email + password
    const emailInput = container.querySelector('input[type="email"], input[placeholder*="@"]') as HTMLInputElement;
    const passInput = container.querySelector('input[type="password"]') as HTMLInputElement;
    if (emailInput) fireEvent.change(emailInput, { target: { value: "owner@acme.com" } });
    fireEvent.submit(form);

    if (passInput) fireEvent.change(passInput, { target: { value: "Password123!" } });

    // Toggle account type (defender -> hunter)
    const hunterRadio = container.querySelector<HTMLInputElement>('input[value="hunter"]');
    if (hunterRadio) fireEvent.click(hunterRadio);

    // 1. API returns HTTP 200 MFA challenge
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, mfaRequired: true, message: "Enter 6-digit code" }), {
        status: 200,
      }),
    );
    fireEvent.submit(form);
    await waitFor(() => expect(container.textContent).toContain("Enter your code."));

    // 2. Submit with invalid <6 digit TOTP
    fireEvent.submit(form);

    // Fill 6-digit TOTP
    const totpInput = container.querySelector('input[maxlength="6"], input[inputmode="numeric"]') as HTMLInputElement;
    if (totpInput) fireEvent.change(totpInput, { target: { value: "123456" } });

    // 2b. HTTP 200 invalid session payload (missing user)
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ success: false }), { status: 200 }));
    fireEvent.submit(form);
    await waitFor(() => expect(container.textContent).toContain("did not include a valid session"));

    // 3. API error 401
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ message: "Invalid code" }), { status: 401 }));
    fireEvent.submit(form);
    await waitFor(() => expect(container.textContent).toContain("Invalid code"));

    // 4. Network error
    fetchSpy.mockRejectedValueOnce(new Error("Network offline"));
    fireEvent.submit(form);
    await waitFor(() => expect(container.textContent).toContain("Network offline"));

    // 5. Success
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, user: { id: "u1", email: "owner@acme.com", fullName: "Owner" } }), {
        status: 200,
      }),
    );
    fireEvent.submit(form);
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(5));

    // Toggle buttons (defender/hunter, rememberMe)
    container.querySelectorAll('input[type="checkbox"]').forEach((cb) => fireEvent.click(cb));
    unmount();
  });

  it("routes an ORG_OWNER with unfinished onboarding directly to /onboarding on sign-in", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          user: { id: "u1", email: "owner@acme.com", fullName: "Owner" },
          memberships: [
            {
              organizationId: "org-1",
              organizationName: "WreckWright",
              organizationSlug: "wreckwright",
              role: "ORG_OWNER",
              onboardingCompletedAt: null,
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const { container, unmount } = renderWithMantine(<LoginPage />);
    const emailInput = container.querySelector<HTMLInputElement>('input[type="email"]')!;
    const passInput = container.querySelector<HTMLInputElement>('input[type="password"]')!;
    fireEvent.change(emailInput, { target: { value: "owner@acme.com" } });
    fireEvent.change(passInput, { target: { value: "StrongPassword#2026!" } });
    fireEvent.submit(container.querySelector("form")!);
    await waitFor(() => expect(container.textContent).toContain("Continuing workspace setup"));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("routes an ORG_OWNER with an already-live workspace to /workspace even if another workspace is unfinished", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          user: { id: "u1", email: "owner@acme.com", fullName: "Owner" },
          memberships: [
            {
              organizationId: "org-live",
              organizationName: "Live Org",
              organizationSlug: "live-org",
              role: "ORG_OWNER",
              onboardingCompletedAt: "2026-12-20T00:00:00.000Z",
            },
            {
              organizationId: "org-draft",
              organizationName: "Draft Org",
              organizationSlug: "draft-org",
              role: "ORG_OWNER",
              onboardingCompletedAt: null,
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const { container, unmount } = renderWithMantine(<LoginPage />);
    const emailInput = container.querySelector<HTMLInputElement>('input[type="email"]')!;
    const passInput = container.querySelector<HTMLInputElement>('input[type="password"]')!;
    fireEvent.change(emailInput, { target: { value: "owner@acme.com" } });
    fireEvent.change(passInput, { target: { value: "StrongPassword#2026!" } });
    fireEvent.submit(container.querySelector("form")!);
    await waitFor(() => expect(container.textContent).toContain("Opening your workspace"));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("covers NewWorkspacePage 3-step registration flow, validation, QR, and submission", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const verifySpy = vi.spyOn(totpVerifyModule, "verifyTotpClient");
    const { container, unmount } = renderWithMantine(<NewWorkspacePage />);
    const form = () => container.querySelector("form")!;
    const textInputs = () =>
      Array.from(container.querySelectorAll<HTMLInputElement>('input:not([type="password"]):not([type="checkbox"])'));
    const passInputs = () => Array.from(container.querySelectorAll<HTMLInputElement>('input[type="password"]'));

    // Step 1: organization. Empty submit is refused.
    fireEvent.submit(form());
    expect(container.textContent).toContain("Enter the organization name and its program address");
    fireEvent.change(textInputs()[0], { target: { value: "Acme Security" } });
    await waitFor(() => expect(textInputs()[1]?.value).toBe("acme-security"));
    fireEvent.change(textInputs()[1], { target: { value: "acme-sec" } });
    fireEvent.change(textInputs()[2], { target: { value: "acme.com" } });
    fireEvent.submit(form());
    await waitFor(() => expect(container.textContent).toContain("Step 2 of 3: Owner account"));

    // Back keeps the organization fields, then forward again.
    fireEvent.click(Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Back")!);
    await waitFor(() => expect(textInputs()[1]?.value).toBe("acme-sec"));
    fireEvent.submit(form());
    await waitFor(() => expect(container.textContent).toContain("Step 2 of 3"));

    // Step 2: owner account. Short -> mismatch -> no terms -> valid.
    fireEvent.change(textInputs()[0], { target: { value: "Sarah Owner" } });
    fireEvent.change(textInputs()[1], { target: { value: "sarah@acme.com" } });
    fireEvent.change(passInputs()[0], { target: { value: "short" } });
    fireEvent.change(passInputs()[1], { target: { value: "short" } });
    fireEvent.submit(form());
    expect(container.textContent).toContain("at least 12 characters");

    fireEvent.change(passInputs()[0], { target: { value: "StrongPass123!" } });
    fireEvent.change(passInputs()[1], { target: { value: "Mismatch123!" } });
    fireEvent.submit(form());
    expect(container.textContent).toContain("do not match");

    fireEvent.change(passInputs()[1], { target: { value: "StrongPass123!" } });
    fireEvent.submit(form());
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("disclosure rules");

    fireEvent.click(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!);

    // Step 3: authenticator
    fireEvent.submit(form());
    await waitFor(() => expect(container.textContent).toContain("Step 3 of 3: Authenticator"));

    // Copy manual secret key button
    const copyBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.toLowerCase().includes("copy"),
    );
    if (copyBtn) fireEvent.click(copyBtn);

    const step2Form = container.querySelector("form")!;
    // 1. Short TOTP (<6 digits)
    fireEvent.submit(step2Form);
    expect(container.textContent).toContain("Enter the 6-digit code");

    const codeInput = step2Form.querySelector<HTMLInputElement>('input[maxlength="6"], input[inputmode="numeric"]')!;
    fireEvent.change(codeInput, { target: { value: "000000" } });

    // 2. Invalid TOTP code
    verifySpy.mockResolvedValueOnce(false);
    fireEvent.submit(step2Form);
    await waitFor(() => expect(container.textContent).toContain("Invalid authenticator code"));

    // 3. Valid TOTP code + server 409 error
    verifySpy.mockResolvedValue(true);
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ message: "Slug already taken" }), { status: 409 }));
    fireEvent.submit(step2Form);
    await waitFor(() => expect(container.textContent).toContain("Slug already taken"));

    // 4. Valid TOTP code + server 201 success
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 201 }));
    fireEvent.submit(step2Form);
    await waitFor(() => expect(container.textContent).toContain("workspace is created"));

    // 5. Back to Step 1 button
    const backBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.toLowerCase().includes("back"),
    );
    if (backBtn) fireEvent.click(backBtn);
    unmount();
  });

  it("covers ProgramsPage directory (populated, search filter, empty/error)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    fetchSpy.mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/v1/public/programs")) {
        return new Response(
          JSON.stringify([
            {
              id: "p1",
              organizationId: "org-1",
              name: "Acme Core VDP",
              slug: "acme-core",
              visibility: "PUBLIC",
              policyMarkdown: "# Safe Harbor",
              organization: { id: "org-1", name: "Acme Corp", slug: "acme", domain: "acme.com", domainVerified: true },
              activeReportsCount: 4,
              defendersCount: 2,
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(null, { status: 401 });
    });
    const p1 = renderWithMantine(<ProgramsPage />);
    await waitFor(() => expect(p1.container.textContent).toContain("Acme Core VDP"));
    const searchInput = p1.container.querySelector("input");
    if (searchInput) {
      fireEvent.change(searchInput, { target: { value: "nonexistent-xyz" } });
      expect(p1.container.textContent).toContain("nonexistent-xyz has no program here.");
      fireEvent.change(searchInput, { target: { value: "acme" } });
    }
    p1.unmount();

    fetchSpy.mockRejectedValue(new Error("offline"));
    const p2 = renderWithMantine(<ProgramsPage />);
    await waitFor(() => expect(p2.container.textContent).toContain("The list did not load."));
    p2.unmount();
  });

  it("covers ProgramDetailPage (404, populated, severity toggles, validation, submit error & success)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // 404 program
    setMockParams({ slug: "missing-prog" });
    fetchSpy.mockImplementation(async () => new Response(null, { status: 404 }));
    const notFoundView = renderWithMantine(<ProgramDetailPage />);
    await waitFor(() => expect(notFoundView.container.textContent).toMatch(/not found/i));
    notFoundView.unmount();

    // Populated program + guest submission
    setMockParams({ slug: "acme-core" });
    let submitCall = 0;
    fetchSpy.mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/v1/public/programs/acme-core")) {
        return new Response(
          JSON.stringify({
            id: "p1",
            organizationId: "org-1",
            name: "Acme Core VDP",
            slug: "acme-core",
            visibility: "PUBLIC",
            policyMarkdown: "# Policy",
            activeReportsCount: 2,
            defendersCount: 1,
            organization: { id: "org-1", name: "Acme", slug: "acme", domain: "acme.com", domainVerified: true },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/pgp-key.asc")) {
        return new Response(
          "# BugBountyTracker Program Keyring: acme-core (recipient_set_version=2)\n-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nMOCK_REC\n-----END PGP PUBLIC KEY BLOCK-----",
          { status: 200 },
        );
      }
      if (url.includes("/api/v1/submission-sessions")) {
        return new Response(
          JSON.stringify({ sessionToken: "sess-tok-1", recipientSetVersion: 2, expiresAt: "2026-12-20T18:00:00.000Z" }),
          { status: 201 },
        );
      }
      if (url.includes("/api/reports/submit")) {
        submitCall += 1;
        if (submitCall === 1) {
          return new Response(JSON.stringify({ message: "Rate limited" }), { status: 429 });
        }
        if (submitCall === 2) {
          throw new Error("Network down");
        }
        return new Response(
          JSON.stringify({
            success: true,
            report: { id: "ACME-01" },
            guestActorId: "guest-actor-1",
            encryptedGuestCredentialsArmored: "-----BEGIN PGP MESSAGE-----\n\nMOCK_CREDS\n-----END PGP MESSAGE-----",
          }),
          { status: 201 },
        );
      }
      return new Response(null, { status: 401 });
    });
    const rules = renderWithMantine(<ProgramDetailPage />);
    await waitFor(() => expect(rules.container.textContent).toContain("Acme Core VDP"));
    expect(rules.container.querySelector('a[href="/programs/acme-core/report"]')).toBeTruthy();
    rules.unmount();

    const detail = renderWithMantine(<ReportPage />);
    const send = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
    const passphrase = () => screen.findByLabelText(/^Recovery passphrase/) as Promise<HTMLInputElement>;
    await send("Seal and send");
    expect(await screen.findByText("Say which system is affected.")).toBeTruthy();

    fireEvent.change(screen.getByRole("combobox", { name: /Affected system/ }), { target: { value: "https://acme.com/api/profile" } });
    fireEvent.change(screen.getByLabelText(/^Title/), { target: { value: "Stored XSS in Profile" } });
    fireEvent.change(screen.getByLabelText(/What happens, and how to repeat it/), { target: { value: "Step 1: navigate to profile..." } });
    fireEvent.change(screen.getByLabelText(/Your name or handle/), { target: { value: "Researcher X" } });
    fireEvent.change(screen.getByLabelText(/Contact email/), { target: { value: "rx@example.com" } });
    fireEvent.change(await passphrase(), { target: { value: "GuestRecoveryPass123!" } });

    // Submit error (429) keeps the draft and locks the passphrase while the retry is pending (Audit #100)
    await send("Seal and send");
    expect(await screen.findByText(/Rate limited/)).toBeTruthy();
    expect((await passphrase()).disabled).toBe(true);

    // Submit network error: still locked
    await send("Try sending again");
    expect(await screen.findByText(/Network down/)).toBeTruthy();
    expect((await passphrase()).disabled).toBe(true);

    // Success: zero plaintext, and the retry reused the same session and ciphertext
    await send("Try sending again");
    await waitFor(() => expect(detail.container.textContent).toContain("ACME-01"));
    expect(detail.container.textContent).toContain("Keep your way back");
    const sessionCalls = fetchSpy.mock.calls.filter((c) => String(c[0]).includes("/api/v1/submission-sessions"));
    expect(sessionCalls).toHaveLength(1);
    const submitCalls = fetchSpy.mock.calls.filter((c) => String(c[0]).includes("/api/reports/submit"));
    expect(submitCalls).toHaveLength(3);
    const body1 = String((submitCalls[0]?.[1] as RequestInit)?.body ?? "");
    const body2 = String((submitCalls[1]?.[1] as RequestInit)?.body ?? "");
    const body3 = String((submitCalls[2]?.[1] as RequestInit)?.body ?? "");
    expect(body2).toBe(body1);
    expect(body3).toBe(body1);
    expect(body3).not.toContain("Stored XSS in Profile");
    expect(body3).not.toContain("Step 1: navigate to profile");
    // The guest key travels in clear, so its user ID must not carry the reporter's identity.
    const { generateOpenPgpV6Keypair: keygen } = await import("@/lib/openpgp-v6");
    expect(keygen).toHaveBeenCalledWith(expect.objectContaining({ name: "BugBountyTracker guest", email: "guest@anon.invalid" }));
    expect(JSON.stringify(vi.mocked(keygen).mock.calls)).not.toMatch(/Researcher X|rx@example\.com/);
    expect(body3).toContain("titleCiphertext");
    expect(body3).toContain("submissionSessionToken");
    detail.unmount();
  });

  it("mounts Cloudflare Turnstile explicit widget with production siteKey and delivers/clears token via callbacks (Audit #98)", () => {
    let capturedOpts: any = null;
    const removeSpy = vi.fn();
    (window as any).turnstile = {
      render: vi.fn((_el: HTMLElement, opts: any) => {
        capturedOpts = opts;
        return "cf-widget-1";
      }),
      remove: removeSpy,
      reset: vi.fn(),
    };
    const onToken = vi.fn();
    const rendered = renderWithMantine(<TurnstileWidget siteKey="0x4AAAAAA_LIVE_SITEKEY" onToken={onToken} />);
    expect((window as any).turnstile.render).toHaveBeenCalledTimes(1);
    expect(capturedOpts.sitekey).toBe("0x4AAAAAA_LIVE_SITEKEY");

    capturedOpts.callback("cf-live-token-xyz");
    expect(onToken).toHaveBeenLastCalledWith("cf-live-token-xyz");

    capturedOpts["expired-callback"]();
    expect(onToken).toHaveBeenLastCalledWith("");

    capturedOpts["error-callback"]();
    expect(onToken).toHaveBeenLastCalledWith("");

    rendered.unmount();
    expect(removeSpy).toHaveBeenCalledWith("cf-widget-1");
    delete (window as any).turnstile;
  });
});
