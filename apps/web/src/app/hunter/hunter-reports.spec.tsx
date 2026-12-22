import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import HunterReportsPage from "./reports/page";

vi.mock("@/lib/openpgp-v6", () => ({
  isArmoredPgpMessage: (val: string | null | undefined) =>
    Boolean(val && val.trim().startsWith("-----BEGIN PGP MESSAGE-----")),
  decryptArmoredOpenPgpText: vi.fn(async ({ armoredMessage }: { armoredMessage: string }) => {
    if (armoredMessage.includes("TITLE_1")) return "SSRF in Webhook Tester";
    if (armoredMessage.includes("BODY_1")) return "Impact: <script>alert(1)</script> **high**";
    return "Decrypted";
  }),
}));

describe("HunterReportsPage (/hunter/reports, FR-1.3)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("shows sign-in prompt on 401 and decrypts submitted reports locally with SafeMarkdown", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({}), { status: 401 }));
    const unauth = renderWithMantine(<HunterReportsPage />);
    await waitFor(() => expect(unauth.container.textContent).toContain("Sign in with your researcher account"));
    unauth.unmount();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => String(input).includes("/api/auth/me")
      ? new Response(JSON.stringify({ user: { id: "u-1" }, memberships: [] }), { status: 200 })
      : new Response(
        JSON.stringify([
          {
            id: "rep-1",
            displayId: "ACME-01",
            programSlug: "acme-web",
            programName: "Acme Web",
            state: "TRIAGING",
            stateVersion: 2,
            operationalLabel: "SSRF",
            cvssScore: 8.6,
            titleCiphertext: "-----BEGIN PGP MESSAGE-----\nTITLE_1\n-----END PGP MESSAGE-----",
            encryptedPayload: "-----BEGIN PGP MESSAGE-----\nBODY_1\n-----END PGP MESSAGE-----",
            createdAt: "2026-12-21T10:00:00.000Z",
          },
        ]),
        { status: 200 },
      ),
    );

    const view = renderWithMantine(<HunterReportsPage />);
    await waitFor(() => expect(screen.getByTestId("hunter-report-rep-1")).toBeTruthy());
    expect(view.container.textContent).toContain("ACME-01");
    expect(view.container.textContent).toContain("8.6");

    fireEvent.click(screen.getByTestId("hunter-report-rep-1").querySelector("button")!);
    fireEvent.change(await screen.findByLabelText(/^Private key/i), {
      target: { value: "-----BEGIN PGP PRIVATE KEY BLOCK-----\nKEY\n-----END PGP PRIVATE KEY BLOCK-----" },
    });
    fireEvent.change(screen.getByLabelText(/Key passphrase/i), {
      target: { value: "ResearcherPassphrase123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Unlock$/ }));

    await waitFor(() => expect(view.container.textContent).toContain("SSRF in Webhook Tester"));
    expect(view.container.querySelectorAll("script")).toHaveLength(0);
    expect(view.container.querySelector("strong")?.textContent).toBe("high");
  });
});
