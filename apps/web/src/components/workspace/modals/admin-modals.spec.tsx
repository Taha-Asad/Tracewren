import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { CreateProgramModal } from "./CreateProgramModal";
import { EditProgramModal } from "./EditProgramModal";
import { InviteMemberModal } from "./InviteMemberModal";
import { RevokeMemberModal } from "./RevokeMemberModal";
import type { ProgramItem, TriageMemberItem } from "../types";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function typeInto(label: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label, { selector: "input, textarea" }), { target: { value } });
}

/** Answers the repository list, and hands every other call to the queue. */
const repos = { connected: true, account: "acme", defaultRepository: "acme/api", repositories: ["acme/api", "acme/web"] };
function serve(list: unknown, ...answers: Response[]) {
  const sent: Array<[string, RequestInit | undefined]> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    if (String(url).endsWith("/github/repositories")) return json(list);
    sent.push([String(url), init]);
    return answers.shift() ?? json({ message: "Unexpected call" }, 500);
  });
  return sent;
}

const program: ProgramItem = {
  id: "p-1", name: "Core", slug: "core", visibility: "PUBLIC", inScope: ["api.acme.com"], outOfScope: [],
  safeHarborPolicy: "", activeReportsCount: 0, defendersCount: 1, rfc9116Url: "", createdAt: "",
};

const member: TriageMemberItem = {
  id: "d-1", userId: "u-2", name: "Dana", email: "dana@acme.com", role: "TRIAGER", programId: "p-1", programName: "Core",
  keyStatus: "Active key", keyFingerprint: "a".repeat(64), activeReportsAssigned: 0, avatarColor: "blue",
};

describe("Owner admin modals (FR-1.3c step-up, FR-2.4, FR-3.8a)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("CreateProgramModal verifies the code, sends structured scope and returns the stored program", async () => {
    const sent = serve(repos, json({ verified: true }), json({ success: true, program: { id: "p-db", slug: "mobile-api", name: "Mobile", inScope: ["api.acme.com"], outOfScope: ["Status page"] } }, 201));
    const onCreated = vi.fn();
    renderWithMantine(<CreateProgramModal opened onClose={vi.fn()} organizationId="org-1" onCreated={onCreated} />);

    // The repository from Settings is offered first, and another one can be chosen.
    expect((await screen.findByLabelText(/^Repository/, { selector: "input" }) as HTMLInputElement).value).toBe("acme/api");
    typeInto(/^Repository/, "acme/web");
    typeInto(/Program name/i, "Mobile");
    typeInto(/Program address/i, "Mobile-API!");
    typeInto(/In scope/i, "api.acme.com\n\n");
    typeInto(/Out of scope/i, "Status page");
    typeInto(/Authenticator code/i, "12a3456");
    fireEvent.click(screen.getByRole("button", { name: /Create program/i }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: "p-db", outOfScope: ["Status page"] }), undefined));
    expect(sent[0][0]).toBe("/api/auth/mfa/step-up");
    expect(JSON.parse(String(sent[0][1]?.body))).toEqual({ totpCode: "123456" });
    const body = JSON.parse(String(sent[1][1]?.body));
    expect(body).toMatchObject({ slug: "mobile-api", inScope: ["api.acme.com"], outOfScope: ["Status page"], repository: "acme/web" });
    expect(body).not.toHaveProperty("totpCode");
  });

  it("CreateProgramModal shows the server's refusal and does not report success", async () => {
    const sent = serve({ connected: false, account: null, defaultRepository: null, repositories: [] }, json({ verified: true }), json({ message: "Finish onboarding and set up the organization recovery key before creating a program." }, 409));
    const onCreated = vi.fn();
    renderWithMantine(<CreateProgramModal opened onClose={vi.fn()} organizationId="org-1" onCreated={onCreated} />);
    expect(await screen.findByText("No GitHub account is connected.")).toBeTruthy();
    typeInto(/Program name/i, "Core");
    typeInto(/Program address/i, "core");
    typeInto(/In scope/i, "api.acme.com");
    typeInto(/Authenticator code/i, "123456");
    fireEvent.click(screen.getByRole("button", { name: /Create program/i }));
    expect(await screen.findByText(/set up the organization recovery key/i)).toBeTruthy();
    expect(JSON.parse(String(sent[1][1]?.body))).not.toHaveProperty("repository");
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("CreateProgramModal requires in-scope assets before calling the server", async () => {
    const sent = serve(repos);
    renderWithMantine(<CreateProgramModal opened onClose={vi.fn()} organizationId="org-1" onCreated={vi.fn()} />);
    await screen.findByLabelText(/^Repository/, { selector: "input" });
    typeInto(/Program name/i, "Core");
    typeInto(/Program address/i, "core");
    typeInto(/Authenticator code/i, "123456");
    fireEvent.submit(screen.getByRole("button", { name: /Create program/i }).closest("form")!);
    expect(await screen.findByText(/at least one in-scope asset/i)).toBeTruthy();
    typeInto(/In scope/i, "api.acme.com");
    typeInto(/^Repository/, "just-a-name");
    fireEvent.submit(screen.getByRole("button", { name: /Create program/i }).closest("form")!);
    expect(await screen.findByText(/Choose the repository/)).toBeTruthy();
    expect(sent).toHaveLength(0);
  });

  it("EditProgramModal sends a new repository, and leaves an untouched one alone", async () => {
    const sent = serve(repos, json({ verified: true }), json({ success: true }), json({ verified: true }), json({ success: true }));
    const onSaved = vi.fn().mockResolvedValue(undefined);
    renderWithMantine(<EditProgramModal program={{ ...program, repository: "acme/api", safeHarborPolicy: "p" }} onClose={vi.fn()} organizationId="org-1" onSaved={onSaved} />);
    expect((await screen.findByLabelText(/^Repository/, { selector: "input" }) as HTMLInputElement).value).toBe("acme/api");
    typeInto(/Program name/i, "Core two");
    typeInto(/Authenticator code/i, "123456");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(sent[1][1]?.body))).toEqual({ name: "Core two" });
    typeInto(/^Repository/, "acme/web");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(2));
    expect(JSON.parse(String(sent[3][1]?.body))).toEqual({ name: "Core two", repository: "acme/web" });
  });

  it("the banner is sent as a picture: with a new program, on its own when edited, and can be taken away", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async (f: File) => ({ width: f.name === "small.png" ? 400 : 3000, height: 300, close: () => {} })));
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:made", revokeObjectURL: () => {} }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ fillRect: vi.fn(), drawImage: vi.fn() } as never);
    const drawn: number[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (this: HTMLCanvasElement, done, type) { drawn.push(this.width); done(new Blob(["x"], { type: type === "image/webp" ? "image/png" : type })); });
    const choose = (name: string, type = "image/png") => fireEvent.change(screen.getByLabelText("Company banner (optional)", { selector: "input" }), { target: { files: [new File(["x"], name, { type })] } });

    const sent = serve(repos, json({ verified: true }), json({ success: true, program: { id: "p-db", slug: "core", name: "Core" } }, 201), json({ message: "The banner is larger than 500 KB." }, 413));
    const onCreated = vi.fn();
    const first = renderWithMantine(<CreateProgramModal opened onClose={vi.fn()} organizationId="org-1" onCreated={onCreated} />);
    await screen.findByLabelText(/^Repository/, { selector: "input" });
    choose("drawing.svg", "image/svg+xml");
    expect(await screen.findByText(/Choose a JPEG, PNG/)).toBeTruthy();
    choose("small.png");
    expect(await screen.findByText(/400 pixels wide/)).toBeTruthy();
    choose("wide.png");
    expect(await screen.findByText("How it looks on your program page.")).toBeTruthy();
    typeInto(/Program name/i, "Core"); typeInto(/Program address/i, "core"); typeInto(/In scope/i, "api.acme.com"); typeInto(/Authenticator code/i, "123456");
    fireEvent.click(screen.getByRole("button", { name: /Create program/i }));
    // The program is there although its banner was refused, and the reason is passed on.
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: "p-db" }), "The banner is larger than 500 KB."));
    expect(drawn).toContain(2000);
    expect([sent[2][0], sent[2][1]?.method, (sent[2][1]?.headers as Record<string, string>)["Content-Type"]]).toEqual(["/api/v1/programs/p-db/banner", "PUT", "image/jpeg"]);
    first.unmount();

    const edits = serve(repos, json({ verified: true }), json({ success: true }));
    const onSaved = vi.fn().mockResolvedValue(undefined);
    renderWithMantine(<EditProgramModal program={{ ...program, repository: "acme/api", bannerVersion: "abc" }} onClose={vi.fn()} organizationId="org-1" onSaved={onSaved} />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove the banner" }));
    typeInto(/Authenticator code/i, "123456");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(edits.map(([url, init]) => [url, init?.method])).toEqual([["/api/auth/mfa/step-up", "POST"], ["/api/v1/programs/p-1/banner", "DELETE"]]);
    vi.unstubAllGlobals();
  });

  it("InviteMemberModal invites to the selected program by slug and reports the server result", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json({ verified: true }))
      .mockResolvedValueOnce(json({ success: true, directAccepted: false, onboardingUrl: "http://localhost/invite?token=x" }));
    const onInvited = vi.fn();
    renderWithMantine(<InviteMemberModal opened onClose={vi.fn()} organizationId="org-1" programsList={[program]} onInvited={onInvited} />);
    typeInto(/^Email/i, "new@acme.com");
    typeInto(/Authenticator code/i, "654321");
    fireEvent.click(screen.getByRole("button", { name: /Add to program/i }));
    await waitFor(() => expect(onInvited).toHaveBeenCalled());
    const body = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
    expect(body).toMatchObject({ email: "new@acme.com", programSlug: "core", programName: "Core", organizationId: "org-1" });
    // The email was not sent, so the link is there to pass on (G-02)
    expect(await screen.findByText("Send new@acme.com this link.")).toBeTruthy();
    expect(document.body.innerHTML).toContain("http://localhost/invite?token=x");
  });

  it("InviteMemberModal shows a rejected code instead of a fake success", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json({ message: "Invalid authenticator code." }, 401));
    const onInvited = vi.fn();
    renderWithMantine(<InviteMemberModal opened onClose={vi.fn()} organizationId="org-1" programsList={[program]} onInvited={onInvited} />);
    typeInto(/^Email/i, "new@acme.com");
    typeInto(/Authenticator code/i, "000000");
    fireEvent.click(screen.getByRole("button", { name: /Add to program/i }));
    expect(await screen.findByText(/Invalid authenticator code/i)).toBeTruthy();
    expect(onInvited).not.toHaveBeenCalled();
  });

  it("RevokeMemberModal offboards through the key-lifecycle route and passes the re-wrap manifest on", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json({ verified: true }))
      .mockResolvedValueOnce(json({ success: true, recipientSetVersion: 3, removedRecipients: 2, affectedReportIds: ["r1", "r2"], rewrapRequired: true }));
    const onRemoved = vi.fn();
    renderWithMantine(<RevokeMemberModal removeMemberTarget={member} organizationId="org-1" onClose={vi.fn()} onRemoved={onRemoved} />);
    typeInto(/Authenticator code/i, "111222");
    fireEvent.click(screen.getByRole("button", { name: /Remove member/i }));
    await waitFor(() => expect(onRemoved).toHaveBeenCalledWith(member, expect.objectContaining({ rewrapRequired: true })));
    expect(fetchSpy.mock.calls[1][0]).toBe("/api/v1/programs/p-1/defenders/d-1/offboard");
  });

  it("RevokeMemberModal keeps the member when the server refuses", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json({ verified: true }))
      .mockResolvedValueOnce(json({ message: "Only ORG_OWNER or ORG_ADMIN may offboard a program defender." }, 403));
    const onRemoved = vi.fn();
    renderWithMantine(<RevokeMemberModal removeMemberTarget={member} organizationId="org-1" onClose={vi.fn()} onRemoved={onRemoved} />);
    typeInto(/Authenticator code/i, "111222");
    fireEvent.click(screen.getByRole("button", { name: /Remove member/i }));
    expect(await screen.findByText(/Only ORG_OWNER or ORG_ADMIN/i)).toBeTruthy();
    expect(onRemoved).not.toHaveBeenCalled();
  });
});
