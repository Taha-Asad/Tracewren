import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import * as totp from "@/lib/totp-verify";
import { DeviceSettings } from "./DeviceSettings";
import { KeysSettings } from "./KeysSettings";
import { SignInSettings } from "./SignInSettings";

vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,QR") } }));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const CODES = Array.from({ length: 10 }, (_, i) => `ABCD-EFGH-JKMN-PQR${i}`);

function serve(routes: Record<string, () => Response>) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (u, init) => routes[`${init?.method ?? "GET"} ${String(u)}`]?.() ?? json({ message: "unexpected" }, 404));
}
const calls = (f: ReturnType<typeof serve>) => f.mock.calls.filter(([, i]) => i?.method && i.method !== "GET").map(([u, i]) => `${i!.method} ${String(u)}`);
afterEach(() => vi.restoreAllMocks());

describe("two-step sign-in (G-03, G-04)", () => {
  it("turns on only after the app's own code was checked here", async () => {
    const check = vi.spyOn(totp, "verifyTotpClient").mockResolvedValueOnce(false).mockResolvedValue(true);
    const f = serve({ "POST /api/auth/enroll-totp": () => json({ enrolled: true }) });
    const onEnrolled = vi.fn();
    renderWithMantine(<SignInSettings email="r@example.com" mfaEnabled={false} onEnrolled={onEnrolled} />);
    fireEvent.click(screen.getByRole("button", { name: "Turn on two-step sign-in" }));
    fireEvent.change(await screen.findByLabelText(/Six-digit code/), { target: { value: "111111" } });
    fireEvent.click(screen.getByRole("button", { name: "Turn it on" }));
    expect(await screen.findByText(/not the code this app should show/)).toBeTruthy();
    expect(calls(f)).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Turn it on" }));
    await waitFor(() => expect(onEnrolled).toHaveBeenCalled());
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("makes ten codes behind a fresh code and shows them once", async () => {
    const f = serve({ "GET /api/auth/recovery-codes": () => json({ total: 0, remaining: 0 }), "POST /api/auth/mfa/step-up": () => json({}), "POST /api/auth/recovery-codes": () => json({ codes: CODES }) });
    renderWithMantine(<SignInSettings email="r@example.com" mfaEnabled onEnrolled={vi.fn()} />);
    expect(await screen.findByText(/a lost phone locks you out/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Make recovery codes" }));
    fireEvent.change(screen.getByLabelText(/Authenticator code/), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Make ten codes" }));
    expect(await screen.findByText(CODES[9])).toBeTruthy();
    expect(calls(f)).toEqual(["POST /api/auth/mfa/step-up", "POST /api/auth/recovery-codes"]);
    fireEvent.click(screen.getByRole("button", { name: "I have saved them" }));
    expect(screen.queryByText(CODES[9])).toBeNull();
  });

  it("will not start a move to a new phone without a recovery code to prove it", async () => {
    serve({ "GET /api/auth/recovery-codes": () => json({ total: 0, remaining: 0 }) });
    renderWithMantine(<SignInSettings email="r@example.com" mfaEnabled onEnrolled={vi.fn()} />);
    await screen.findByText(/a lost phone locks you out/);
    fireEvent.click(screen.getByRole("button", { name: "Move to a new phone" }));
    expect(await screen.findByText("You need a recovery code first.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Use the new app" })).toBeNull();
  });
});

describe("devices (G-13)", () => {
  it("names this device and signs another one out", async () => {
    let ended = false;
    const row = { ipAddress: "10.0.0.2", createdAt: "2026-12-20T10:00:00Z", expiresAt: "2027-01-20T10:00:00Z" };
    const f = serve({
      "GET /api/auth/sessions": () => json([{ ...row, id: "a", userAgent: "X11; Linux Firefox/140", current: true }, ...(ended ? [] : [{ ...row, id: "b", userAgent: "iPhone Safari/605", current: false }])]),
      "DELETE /api/auth/sessions/b": () => { ended = true; return json({ success: true }); },
    });
    renderWithMantine(<DeviceSettings />);
    expect(await screen.findByText("This device")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("Safari on iPhone or iPad was signed out.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    expect(calls(f)).toEqual(["DELETE /api/auth/sessions/b"]);
  });
});

it("tells someone without an authenticator how to be able to revoke a key", async () => {
  serve({ "GET /api/v1/keys": () => json([{ id: "k", fingerprint: "b".repeat(64), isActive: true, createdAt: "2026-12-01T00:00:00Z", revokedAt: null }]) });
  renderWithMantine(<KeysSettings userName="R" userEmail="r@example.com" mfaEnabled={false} onRewrapNeeded={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Revoke" }));
  expect(screen.getByRole("link", { name: "Set it up" }).getAttribute("href")).toBe("#sign-in");
  expect((screen.getByRole("button", { name: "Revoke key" }) as HTMLButtonElement).disabled).toBe(true);
});
