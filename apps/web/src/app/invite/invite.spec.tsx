import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { setMockSearchParams } from "../../../vitest.setup";
import InvitePage from "./page";

const TOKEN = "ab".repeat(24);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const invitation = { kind: "DEFENDER", role: "TRIAGER", organizationName: "Acme", programName: "Core", programSlug: "core", email: "new@acme.com", expiresAt: "2027-01-05T00:00:00Z", status: "OPEN" };

function serve(me: string | null, over = {}, accept = () => json({ success: true })) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (u) => {
    const url = String(u);
    if (url.endsWith("/lookup")) return json({ ...invitation, ...over });
    if (url.endsWith("/accept")) return accept();
    if (url === "/api/auth/me") return me ? json({ user: { id: "u", email: me } }) : json({}, 401);
    return json({}, 404);
  });
}
const open = (token = TOKEN) => { window.history.replaceState(null, "", `/invite?token=${token}`); setMockSearchParams(`token=${token}`); return renderWithMantine(<InvitePage />); };
afterEach(() => { vi.restoreAllMocks(); window.history.replaceState(null, "", "/"); setMockSearchParams(""); });

describe("invitation links (G-02, G-27)", () => {
  it("does not ask the server about a broken link", async () => {
    const f = serve(null);
    open("nope");
    expect(await screen.findByText("This invitation link does not work.")).toBeTruthy();
    expect(f.mock.calls.some(([u]) => String(u).includes("invitations"))).toBe(false);
  });

  it("sends a visitor to sign in or sign up, and back here", async () => {
    serve(null);
    open();
    expect(await screen.findByRole("heading", { name: "Join Acme." })).toBeTruthy();
    const back = encodeURIComponent(`/invite?token=${TOKEN}`);
    expect(screen.getAllByRole("link", { name: "Sign in" }).some((a) => a.getAttribute("href") === `/auth/login?next=${back}`)).toBe(true);
    expect(screen.getByRole("link", { name: "Create an account" }).getAttribute("href")).toBe(`/auth/register?next=${back}&email=new%40acme.com`);
    expect(screen.queryByRole("button", { name: "Accept the invitation" })).toBeNull();
  });

  it("does not offer it to another account", async () => {
    serve("other@acme.com");
    open();
    expect(await screen.findByText("You are signed in as other@acme.com.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Accept the invitation" })).toBeNull();
  });

  it("shows the reason when it can no longer be accepted", async () => {
    const f = serve("New@acme.com", {}, () => json({ message: "This invitation was already used." }, 409));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Accept the invitation" }));
    await waitFor(() => expect(screen.getByText(/already used/)).toBeTruthy());
    expect(JSON.parse(String(f.mock.calls.find(([u]) => String(u).endsWith("/accept"))![1]?.body))).toEqual({ token: TOKEN });
  });

  it("explains one that has expired", async () => {
    serve(null, { status: "EXPIRED", kind: "RESEARCHER" });
    open();
    expect(await screen.findByText("This invitation has expired.")).toBeTruthy();
  });
});
