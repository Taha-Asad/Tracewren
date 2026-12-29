import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { StorageQuotaPanel } from "./StorageQuotaPanel";
import { formatBytes } from "./quota-api";

const ORG = "11111111-1111-4111-8111-111111111111";
const usage = (warnings: string[], granted = "0") => ({
  organizationId: ORG,
  intake: { usedBytes: "19000000", quotaBytes: "20971520", newSubmissionCeilingBytes: "19922944", percent: 90.6 },
  reserve: { usedBytes: "6291456", quotaBytes: "6291456", priority0FloorStartsAtBytes: "5984256", percent: 100, emergencyGrantedBytes: granted },
  r2: { usedBytes: "0", quotaBytes: "1073741824", percent: 0 },
  warnings,
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("StorageQuotaPanel (FR-8.4)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the SRS warnings and lets an owner add emergency space after an authenticator check", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json(usage(["INTAKE_QUOTA_90_PERCENT", "READ_ONLY_CAPACITY_LOCK"])))
      .mockResolvedValueOnce(json({ verified: true }))
      .mockResolvedValueOnce(json({ granted: true }))
      .mockResolvedValueOnce(json(usage(["INTAKE_QUOTA_90_PERCENT"], "1048576")));
    renderWithMantine(<StorageQuotaPanel orgId={ORG} role="ORG_OWNER" />);

    expect(await screen.findByTestId("quota-warning-READ_ONLY_CAPACITY_LOCK")).toBeTruthy();
    expect(screen.getByTestId("quota-warning-INTAKE_QUOTA_90_PERCENT")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Add 1 MiB" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Authenticator code"), { target: { value: "123456" } });
    fireEvent.click(button);

    await screen.findByText("Added 1 MiB of emergency security space.");
    expect(fetchSpy.mock.calls[1][0]).toBe("/api/auth/mfa/step-up");
    expect(fetchSpy.mock.calls[2][0]).toBe(`/api/v1/admin/organizations/${ORG}/quota`);
    expect((fetchSpy.mock.calls[2][1] as RequestInit).method).toBe("PATCH");
  });

  it("does not offer the grant to non-owners, and shows a refused grant's reason", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(json(usage(["READ_ONLY_CAPACITY_LOCK"])));
    const admin = renderWithMantine(<StorageQuotaPanel orgId={ORG} role="ORG_ADMIN" />);
    await screen.findByTestId("quota-warning-READ_ONLY_CAPACITY_LOCK");
    expect(screen.queryByRole("button", { name: "Add 1 MiB" })).toBeNull();
    admin.unmount();

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(json(usage(["READ_ONLY_CAPACITY_LOCK"])))
      .mockResolvedValueOnce(json({ message: "The authenticator code was not accepted." }, 401));
    renderWithMantine(<StorageQuotaPanel orgId={ORG} role="ORG_OWNER" />);
    fireEvent.change(await screen.findByLabelText("Authenticator code"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Add 1 MiB" }));
    await waitFor(() => expect(screen.getByText("The authenticator code was not accepted.")).toBeTruthy());
  });

  it("formats byte counts", () => {
    expect(formatBytes("512")).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KiB");
    expect(formatBytes("20971520")).toBe("20.0 MiB");
    expect(formatBytes("1073741824")).toBe("1.00 GiB");
  });
});
