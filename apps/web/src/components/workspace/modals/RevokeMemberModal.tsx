"use client";

import React, { useState } from "react";
import { Modal, Stack } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import type { TriageMemberItem } from "../types";
import { offboardServerDefender, type OffboardResult } from "../storage";
import { StepUpCodeInput } from "../StepUpCodeInput";

export interface RevokeMemberModalProps {
  removeMemberTarget: TriageMemberItem | null;
  organizationId: string;
  onClose: () => void;
  /** Called with the server's offboarding result so the caller can reload members and flag re-wraps. */
  onRemoved: (member: TriageMemberItem, result: OffboardResult) => void;
}

/**
 * FR-3.8a / FR-1.3c (3): removes a defender from a program. The server deactivates the membership,
 * bumps the program recipient-set version and deletes the member's REPORT_RECIPIENT rows. Reports
 * they could read still hold ciphertext encrypted to their key until they are re-wrapped (FR-3.8b).
 */
export function RevokeMemberModal({ removeMemberTarget, organizationId, onClose, onRemoved }: RevokeMemberModalProps) {
  const [code, setCode] = useState("");
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (removing) return;
    setCode("");
    setError(null);
    onClose();
  };

  const confirm = async () => {
    if (!removeMemberTarget) return;
    if (!removeMemberTarget.programId) {
      setError("This member's program is unknown. Reload the member list and try again.");
      return;
    }
    setRemoving(true);
    setError(null);
    try {
      const result = await offboardServerDefender({
        orgId: organizationId,
        programId: removeMemberTarget.programId,
        defenderId: removeMemberTarget.id,
        totpCode: code,
      });
      setCode("");
      onRemoved(removeMemberTarget, result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The member could not be removed.");
    } finally {
      setRemoving(false);
    }
  };

  return (
    <Modal
      opened={!!removeMemberTarget}
      onClose={close}
      title={`Remove ${removeMemberTarget?.name ?? "this person"}?`}
      centered
    >
      <Stack gap={18}>
        <p>They lose access to <strong>{removeMemberTarget?.programName}</strong> straight away and are left out of new reports. Reports they could already read stay sealed to their key until you re-seal them.</p>
        <StepUpCodeInput value={code} onChange={setCode} disabled={removing}
          description="Removing a member is an owner action and needs a fresh authenticator code." />
        {error && <Note kind="bad" title="Nobody was removed">{error}</Note>}
        <div className="u-row">
          <Button kind="plain" onClick={close} disabled={removing}>Cancel</Button>
          <Button kind="danger" disabled={removing} onClick={() => void confirm()}>Remove member</Button>
        </div>
      </Stack>
    </Modal>
  );
}
