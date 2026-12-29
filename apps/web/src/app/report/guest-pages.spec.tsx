import { createGuestRecoveryPackage, decryptGuestCredentialsArmored, unlockPrivateKeyArmored } from "@/lib/openpgp-v6";
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import GuestReportRestorePage from "./restore/page";
import GuestReportTrackPage from "./track/[id]/page";
import { saveEncryptedKey, listEncryptedKeys } from "@/lib/key-vault";

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
  usePathname: () => "/report/track/11111111-1111-4111-8111-111111111111",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ id: "11111111-1111-4111-8111-111111111111" }),
}));

vi.mock("@/lib/key-vault", () => ({
  saveEncryptedKey: vi.fn(async (record: any) => ({ ...record, updatedAt: new Date().toISOString() })),
  listEncryptedKeys: vi.fn(async () => []),
}));

vi.mock("@/lib/openpgp-v6", () => ({
  isArmoredPgpMessage: (val: string | null | undefined) =>
    Boolean(val && val.trim().startsWith("-----BEGIN PGP MESSAGE-----")),
  decryptGuestRecoveryPackage: vi.fn(async (pkg: any, passphrase: string) => {
    if (passphrase !== "RecoveryPassphrase123!") throw new Error("Bad passphrase");
    return {
      report_id: pkg.report_id,
      guest_actor_id: pkg.guest_actor_id,
      access_token: "guest-bearer-token-xyz",
      armored_private_key: "-----BEGIN PGP PRIVATE KEY BLOCK-----\nMOCK\n-----END PGP PRIVATE KEY BLOCK-----",
    };
  }),
  decryptArmoredOpenPgpText: vi.fn(async ({ armoredMessage }: { armoredMessage: string }) => {
    if (armoredMessage.includes("ENC_TITLE")) return "Reflected XSS in Search";
    if (armoredMessage.includes("ENC_TEAM")) return "The fix is live, please test.";
    if (armoredMessage.includes("ENC_WHY")) return "It needs one click from the victim.";
    if (armoredMessage.includes("ENC_BODY")) return "PoC: <script>alert(1)</script> **verified**";
    return "Decrypted comment";
  }),
  unlockPrivateKeyArmored: vi.fn(async () => ({ unlockedArmored: "UNLOCKED", fingerprint: "c".repeat(64) })),
  signatureHeader: (armor: string) => btoa(armor),
  decryptGuestCredentialsArmored: vi.fn(async () => ({
    report_id: "11111111-1111-4111-8111-111111111111",
    guest_actor_id: "22222222-2222-4222-8222-222222222222",
    access_token: "rotated-bearer-token-999",
  })),
  createGuestRecoveryPackage: vi.fn(async (p: any) => ({ sealed: p.accessToken })),
  computeUtf8Sha256Hex: vi.fn(async () => "a".repeat(64)),
  encryptForRecipients: vi.fn(async () => ({
    armored: "-----BEGIN PGP MESSAGE-----\nCIPHERTEXT\n-----END PGP MESSAGE-----",
    seipdv2BodySha256: "d".repeat(64),
  })),
  parseProgramKeyringArmor: vi.fn(() => ({
    publicKeys: ["-----BEGIN PGP PUBLIC KEY BLOCK-----\nPROGRAM\n-----END PGP PUBLIC KEY BLOCK-----"],
    recipientSetVersion: 4,
  })),
  generateGuestNonceHex: vi.fn(() => "b".repeat(32)),
  signGuestPopPayload: vi.fn(async () => ({
    canonicalPayload: "{}",
    detachedSignatureArmor: "-----BEGIN PGP SIGNATURE-----\nMOCKSIG\n-----END PGP SIGNATURE-----",
  })),
}));

function renderWithMantine(ui: React.ReactElement) {
  return render(<MantineProvider>{ui}</MantineProvider>);
}

describe("Guest Report Restore & Track Pages (FR-1.6a–f, FR-3.2, FR-8.1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/report/track/11111111-1111-4111-8111-111111111111");
  });

  it("restores a .bbt-recovery.json package into IndexedDB (never sessionStorage) and navigates via #token= fragment with zero network calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const sessionSetSpy = vi.spyOn(Storage.prototype, "setItem");
    const pkg = {
      version: 1,
      format: "openpgp-symenc-seipdv2",
      report_id: "11111111-1111-4111-8111-111111111111",
      guest_actor_id: "22222222-2222-4222-8222-222222222222",
      key_fingerprint: "c".repeat(64),
      encrypted_recovery_bundle: "-----BEGIN PGP MESSAGE-----\nBUNDLE\n-----END PGP MESSAGE-----",
    };

    renderWithMantine(<GuestReportRestorePage />);

    fireEvent.change(screen.getByLabelText("Contents of .bbt-recovery.json"), {
      target: { value: JSON.stringify(pkg) },
    });
    fireEvent.change(screen.getByLabelText(/^Recovery passphrase/), {
      target: { value: "RecoveryPassphrase123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Open my report" }));

    await waitFor(() => {
      expect(screen.getByTestId("restored-session-card")).toBeTruthy();
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    // Audit #142 F2 / FR-1.6b: zero sessionStorage or localStorage writes
    expect(sessionSetSpy).not.toHaveBeenCalled();
    expect(window.sessionStorage.length).toBe(0);
    expect(window.localStorage.length).toBe(0);

    // Encrypted private key saved strictly to IndexedDB key vault
    expect(saveEncryptedKey).toHaveBeenCalledWith(
      expect.objectContaining({
        fingerprint: "c".repeat(64),
        userId: "guest:11111111-1111-4111-8111-111111111111",
        privateKeyArmored: "-----BEGIN PGP PRIVATE KEY BLOCK-----\nMOCK\n-----END PGP PRIVATE KEY BLOCK-----",
      }),
    );

    // Token is passed strictly via URL fragment for immediate replaceState scrubbing on the tracker
    fireEvent.click(screen.getByRole("button", { name: "Open my report" }));
    expect(pushMock).toHaveBeenCalledWith(
      "/report/track/11111111-1111-4111-8111-111111111111#token=guest-bearer-token-xyz",
    );
  });

  it("scrubs #token= fragment via replaceState, loads encrypted key from IndexedDB, decrypts with SafeMarkdown, signs POST_COMMENT, and rotates token signature-only", async () => {
    vi.mocked(listEncryptedKeys).mockResolvedValueOnce([
      {
        fingerprint: "c".repeat(64),
        userId: "guest:11111111-1111-4111-8111-111111111111",
        label: "Guest report 11111111-1111-4111-8111-111111111111",
        publicKeyArmored: "",
        privateKeyArmored: "-----BEGIN PGP PRIVATE KEY BLOCK-----\nFROM_IDB\n-----END PGP PRIVATE KEY BLOCK-----",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);

    window.history.replaceState(
      null,
      "",
      "/report/track/11111111-1111-4111-8111-111111111111?ref=mail#token=secret-fragment-token",
    );
    const replaceSpy = vi.spyOn(window.history, "replaceState");

    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/guest") && (!init?.method || init.method === "GET")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: "11111111-1111-4111-8111-111111111111",
            displayId: "BBT-01",
            state: "RETEST_PENDING",
            stateVersion: 2,
            program: { slug: "test-program" },
            guestPublicKey: "-----BEGIN PGP PUBLIC KEY BLOCK-----\nGUEST\n-----END PGP PUBLIC KEY BLOCK-----",
            titleCiphertext: "-----BEGIN PGP MESSAGE-----\nENC_TITLE\n-----END PGP MESSAGE-----",
            encryptedPayload: "-----BEGIN PGP MESSAGE-----\nENC_BODY\n-----END PGP MESSAGE-----",
            messages: [{ id: "m-1", lane: "RESEARCHER_ORG", senderActorType: "DEFENDER", encryptedBody: "-----BEGIN PGP MESSAGE-----\nENC_TEAM\n-----END PGP MESSAGE-----", createdAt: "2026-12-20T10:00:00Z" }],
            cvssHistory: [{ id: "s-1", newVector: "v", newScore: "6.1", explanationCiphertext: "-----BEGIN PGP MESSAGE-----\nENC_WHY\n-----END PGP MESSAGE-----", createdAt: "2026-12-20T10:00:00Z" }],
            remediations: [{ id: "33333333-3333-4333-8333-333333333333", attemptNo: 1, status: "DEPLOYED" }],
          }),
        };
      }
      if (url.endsWith("/guest/mutate")) {
        return { ok: true, status: 200, json: async () => ({ success: true }) };
      }
      if (url.endsWith("/guest/keyring")) {
        return { ok: true, status: 200, text: async () => "program-keyring" };
      }
      if (url.endsWith("/guest-token/rotate")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            encryptedGuestCredentialsArmored: "-----BEGIN PGP MESSAGE-----\nROTATED\n-----END PGP MESSAGE-----",
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(fetchMock as any);

    const { container } = renderWithMantine(<GuestReportTrackPage />);

    await waitFor(() => {
      expect(screen.getByTestId("guest-report-view")).toBeTruthy();
    });

    // Fragment was scrubbed immediately and encrypted key was loaded from IndexedDB
    expect(replaceSpy).toHaveBeenCalledWith(null, "", "/report/track/11111111-1111-4111-8111-111111111111");
    expect(window.location.hash).toBe("");
    expect(window.location.search).toBe(""); // FR-1.6d: bare pathname only
    expect(listEncryptedKeys).toHaveBeenCalledWith("guest:11111111-1111-4111-8111-111111111111");
    await waitFor(() => {
      expect((screen.getByLabelText("Private key") as HTMLTextAreaElement).value).toContain(
        "FROM_IDB",
      );
    });

    // Unlock and decrypt OpenPGP v6 report in browser (key already loaded from IndexedDB!)
    fireEvent.change(screen.getByLabelText("Recovery passphrase"), {
      target: { value: "GuestKeyPassword123!" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));

    await waitFor(() => {
      expect(screen.getByText("Reflected XSS in Search")).toBeTruthy();
    });

    // G-29: what the team wrote, and why they scored it so, is there for a guest too
    expect(await screen.findByText("The fix is live, please test.")).toBeTruthy();
    expect(await screen.findByText("It needs one click from the victim.")).toBeTruthy();

    // SafeMarkdown neutralized <script> while keeping **verified**
    expect(container.querySelectorAll("script")).toHaveLength(0);
    expect(Array.from(container.querySelectorAll("strong"), (el) => el.textContent)).toContain("verified");

    // Sign and post comment
    fireEvent.change(screen.getByLabelText("Write to the team"), {
      target: { value: "Additional stack trace attached." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      const mutateCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/guest/mutate"));
      expect(mutateCall).toBeTruthy();
      const headers = mutateCall?.[1]?.headers as Record<string, string>;
      expect(headers["X-Guest-Token"]).toBe("secret-fragment-token");
      // A real browser refuses header values with line breaks, so the value must survive the Headers class.
      expect(atob(new Headers(headers).get("X-Guest-Signature")!)).toContain("-----BEGIN PGP SIGNATURE-----");
      const body = JSON.parse(String(mutateCall?.[1]?.body));
      expect(body.encryptedBody).toContain("-----BEGIN PGP MESSAGE-----");
      expect(body.encryptedBody).not.toContain("Additional stack trace attached.");
      expect(body.payloadSha256).toBe("d".repeat(64));
    });

    // Rotate token via signature-only endpoint (no X-Guest-Token header sent!)
    // The server replaces the link at once, so a wrong passphrase must stop before that call (G-32).
    const replace = async (passphrase: string) => {
      fireEvent.click(await screen.findByRole("button", { name: "Replace my private link" }));
      fireEvent.change(screen.getByLabelText("Recovery passphrase"), { target: { value: passphrase } });
      fireEvent.click(screen.getByRole("button", { name: "Replace the link" }));
    };
    const rotations = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/guest-token/rotate"));
    vi.mocked(unlockPrivateKeyArmored).mockRejectedValueOnce(new Error("bad"));
    await replace("wrong passphrase");
    expect(await screen.findByText(/Nothing was changed/)).toBeTruthy();
    expect(rotations()).toHaveLength(0);

    await replace("RecoveryPassphrase123!");
    // The new link is saved in a new recovery file, because the old file holds the old link.
    await waitFor(() => expect(decryptGuestCredentialsArmored).toHaveBeenCalledWith(expect.objectContaining({ armoredCredentials: expect.stringContaining("PGP MESSAGE") })));
    await waitFor(() => expect(createGuestRecoveryPackage).toHaveBeenCalledWith(expect.objectContaining({ accessToken: "rotated-bearer-token-999", passphrase: "RecoveryPassphrase123!" })));
    await waitFor(() => {
      const rotateCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/guest-token/rotate"));
      expect(rotateCall).toBeTruthy();
      const headers = rotateCall?.[1]?.headers as Record<string, string>;
      expect(headers["X-Guest-Token"]).toBeUndefined();
      // A real browser refuses header values with line breaks, so the value must survive the Headers class.
      expect(atob(new Headers(headers).get("X-Guest-Signature")!)).toContain("-----BEGIN PGP SIGNATURE-----");
    });
  });
});
