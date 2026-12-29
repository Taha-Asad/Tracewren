import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { setMockParams } from "../../../vitest.setup";
import ProgramPage from "./[slug]/page";
import ReportPage from "./[slug]/report/page";

const program = { id: "p1", organizationId: "org-1", name: "Acme VDP", slug: "acme", visibility: "PUBLIC", policyMarkdown: "# Policy", contactEmail: "sec@acme.test", inScope: ["app.acme.test"], organization: { id: "org-1", name: "Acme", slug: "acme", domain: "acme.test", domainVerified: true } };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** `me` is what the session answers: memberships, or null when signed out. */
function serve(me: Array<{ organizationId: string; role: string }> | null, over: object = {}) {
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith("/public/programs/acme")) return json({ ...program, ...over });
    if (url.endsWith("/acknowledgments") || url.endsWith("/v1/keys")) return json([]);
    if (url.endsWith("/auth/me") && me) return json({ user: { id: "u-1", email: "me@acme.test", fullName: null }, memberships: me });
    return json({}, 401);
  });
}
const reportLinks = (c: HTMLElement) => c.querySelectorAll('a[href="/programs/acme/report"]').length;

describe("a program seen by its own team", () => {
  beforeEach(() => setMockParams({ slug: "acme" }));
  afterEach(() => vi.restoreAllMocks());

  it("has no way to report, and leads to the workspace of that organization", async () => {
    serve([{ organizationId: "org-9", role: "ORG_OWNER" }, { organizationId: "org-1", role: "ORG_OWNER" }]);
    const { container } = renderWithMantine(<ProgramPage />);
    expect(await screen.findByText("This is your own program.")).toBeTruthy();
    expect(reportLinks(container)).toBe(0);
    expect(screen.queryByText("How reporting works")).toBeNull();
    expect(screen.queryByText("Yours could be the first name.")).toBeNull();
    expect(screen.getByRole("link", { name: "Manage program" }).getAttribute("href")).toBe("/workspace?view=programs&orgId=org-1");
  });

  it("does not offer to manage it to those who may not", async () => {
    serve([{ organizationId: "org-1", role: "ORG_DEFENDER" }]);
    renderWithMantine(<ProgramPage />);
    expect(await screen.findByRole("link", { name: "Open in workspace" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Manage program" })).toBeNull();
  });

  it.each([["a guest", null], ["a member of another organization", [{ organizationId: "org-9", role: "ORG_OWNER" }]]])("stays the normal page for %s", async (_who, me) => {
    serve(me);
    const { container } = renderWithMantine(<ProgramPage />);
    expect(await screen.findByText("How reporting works")).toBeTruthy();
    expect(reportLinks(container)).toBe(3);
    expect(screen.queryByText("This is your own program.")).toBeNull();
  });

  it("says who a paused program is hidden from", async () => {
    serve([{ organizationId: "org-1", role: "ORG_OWNER" }], { submissionsPaused: true });
    renderWithMantine(<ProgramPage />);
    expect(await screen.findByText(/new reports are paused/)).toBeTruthy();
  });

  it("shows no form at the report address either", async () => {
    serve([{ organizationId: "org-1", role: "ORG_ADMIN" }]);
    const { container } = renderWithMantine(<ReportPage />);
    expect(await screen.findByText(/cannot report to their own organization/)).toBeTruthy();
    expect(container.querySelector("form")).toBeNull();
  });
});
