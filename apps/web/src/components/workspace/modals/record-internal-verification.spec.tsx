import React from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { RecordInternalVerificationModal } from "./RecordInternalVerificationModal";

async function choose(option: string) {
  fireEvent.click(screen.getByRole("combobox", { name: /Result/ }));
  fireEvent.click(await screen.findByRole("option", { name: option }));
}

function fill() {
  fireEvent.change(screen.getByLabelText(/Where you tested/i), { target: { value: "staging 2.4.1" } });
  fireEvent.change(screen.getByLabelText(/Who tested/i), { target: { value: "Dana" } });
  fireEvent.change(screen.getByLabelText(/What you did and saw/i), { target: { value: "Replayed the PoC; now 403." } });
  fireEvent.click(screen.getByLabelText(/wrote or reviewed this fix myself/i));
}

describe("RecordInternalVerificationModal (FR-7.2)", () => {
  it("passes the conflict-of-interest disclosure and closes only after the server accepts", async () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    renderWithMantine(<RecordInternalVerificationModal opened onClose={onClose} onConfirm={onConfirm} />);
    await choose("It is fixed");
    fill();
    fireEvent.click(screen.getByRole("button", { name: /Record the result/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onConfirm).toHaveBeenCalledWith({
      outcome: "PASS",
      environment: "staging 2.4.1",
      testerName: "Dana",
      notes: "Replayed the PoC; now 403.",
      evidenceLog: "",
      verifierAuthoredFix: true,
    });
  });

  it("keeps the form open and shows the server's reason when recording fails", async () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn().mockRejectedValue(new Error("remediationRecordId is not the active deployed remediation attempt."));
    renderWithMantine(<RecordInternalVerificationModal opened onClose={onClose} onConfirm={onConfirm} />);
    await choose("It is fixed");
    fill();
    fireEvent.click(screen.getByRole("button", { name: /Record the result/i }));
    expect(await screen.findByText(/not the active deployed remediation attempt/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("never assumes a result: nothing is recorded until someone says what they saw", async () => {
    const onConfirm = vi.fn();
    renderWithMantine(<RecordInternalVerificationModal opened onClose={vi.fn()} onConfirm={onConfirm} />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: /Record the result/i }));
    expect(await screen.findByText("Say whether the problem still happens.")).toBeTruthy();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("starts empty: no pre-filled fake environment, notes or evidence", () => {
    renderWithMantine(<RecordInternalVerificationModal opened onClose={vi.fn()} onConfirm={vi.fn()} />);
    expect((screen.getByLabelText(/Where you tested/i) as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText(/What you did and saw/i) as HTMLTextAreaElement).value).toBe("");
    expect(document.body.textContent).not.toMatch(/v0\.8\.4|Merkle|Curve25519 defender key/);
  });
});
