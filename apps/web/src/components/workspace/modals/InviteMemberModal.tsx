"use client";

import React, { useState } from "react";
import { Modal, Select, Stack, TextInput } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import type { ProgramItem } from "../types";
import { sendMemberInviteApi, type MemberInviteResponse } from "../workspace-actions";
import { StepUpCodeInput } from "../StepUpCodeInput";

export interface InviteMemberModalProps {
  opened: boolean;
  onClose: () => void;
  organizationId: string;
  programsList: ProgramItem[];
  /** Called after the server accepted the invitation, so the caller can reload the member list. */
  onInvited: (result: MemberInviteResponse, email: string) => void;
}

const ROLES = [
  { label: "Lead triager: triages and coordinates", value: "LEAD_TRIAGER" },
  { label: "Triager: reproduces and verifies reports", value: "TRIAGER" },
  { label: "Code reviewer: checks fix commits", value: "REVIEWER" },
  { label: "Remediation engineer: writes fixes", value: "REMEDIATOR" },
];

/** FR-1.3c (3): adding a program member is an owner action that needs a fresh authenticator code. */
export function InviteMemberModal({ opened, onClose, organizationId, programsList, onInvited }: InviteMemberModalProps) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("TRIAGER");
  const [programSlug, setProgramSlug] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ response: MemberInviteResponse; email: string } | null>(null);

  const selectedSlug = programSlug ?? programsList[0]?.slug ?? null;
  const program = programsList.find((p) => p.slug === selectedSlug);

  const reset = () => {
    setEmail(""); setRole("TRIAGER"); setCode(""); setError(null); setResult(null);
  };
  const close = () => {
    if (sending) return;
    reset();
    onClose();
  };

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    setError(null);
    if (!program) {
      setError("Create a program first: people are added to a program.");
      return;
    }
    setSending(true);
    const target = email.trim();
    try {
      const response = await sendMemberInviteApi({
        email: target,
        role,
        programName: program.name,
        programSlug: program.slug,
        organizationId,
        totpCode: code,
      });
      setResult({ response, email: target });
      setCode("");
      onInvited(response, target);
    } catch (err) {
      setError(err instanceof Error ? err.message : "They were not added.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={close}
      title={result ? (result.response.directAccepted ? "Added" : "Not added yet") : "Add someone to a program"}
      centered

    >
      {result ? (
        <Stack gap={18}>
          {result.response.directAccepted ? (
            <Note kind="ok" title={`${result.email} was added.`}>They can open this program once their key is registered. Older reports have to be sealed again for them.</Note>
          ) : (
            // The invitation link cannot be redeemed yet (gap report G-02), so it is not offered as a way in.
            <Note kind="wait" title={`${result.email} has no account here yet.`}>Ask them to create one with this email address. Then add them again, and they join straight away.</Note>
          )}
          <div className="u-row">
            <Button kind="quiet" onClick={reset}>Add another</Button>
            <Button onClick={close}>Done</Button>
          </div>
        </Stack>
      ) : (
        <form onSubmit={submit}>
          <Stack gap={18}>
            <TextInput label="Work email" placeholder="defender@example.com" required type="email" value={email}
              disabled={sending} onChange={(e) => setEmail(e.currentTarget.value)}
              description="They need an account here first. You can add them as soon as they have one." />
            <Select label="Role" data={ROLES} value={role} disabled={sending} onChange={(v) => setRole(v || "TRIAGER")} />
            <Select
              label="Program"
              data={programsList.map((p) => ({ label: p.name, value: p.slug }))}
              value={selectedSlug}
              disabled={sending || programsList.length === 0}
              placeholder={programsList.length === 0 ? "No programs yet" : undefined}
              onChange={(v) => setProgramSlug(v)}
            />
            <StepUpCodeInput value={code} onChange={setCode} disabled={sending}
              description="Adding a member needs a fresh authenticator code." />
            {error && <Note kind="bad" title="They were not added">{error}</Note>}
            <div className="u-row">
              <Button kind="plain" onClick={close} disabled={sending}>Cancel</Button>
              <Button type="submit" disabled={sending || programsList.length === 0}>Add to program</Button>
            </div>
          </Stack>
        </form>
      )}
    </Modal>
  );
}
