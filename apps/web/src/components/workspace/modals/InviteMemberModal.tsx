"use client";

import React, { useState } from "react";
import { Modal, Select, Stack, TextInput } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { PROGRAM_ROLES } from "../roles";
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

const ROLES = [...PROGRAM_ROLES, { value: "RESEARCHER", label: "Researcher: may report to a private program" }];

/** The link works once and only for the invited address, so it is safe to pass on by hand when email is not set up. */
function InviteLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => void navigator.clipboard.writeText(url).then(() => setCopied(true), () => setCopied(false));
  return (
    <Stack gap={8}>
      <TextInput label="Invitation link" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
      <div><Button kind="quiet" icon={copied ? "check" : "copy"} onClick={copy}>{copied ? "Copied" : "Copy the link"}</Button></div>
    </Stack>
  );
}

/** FR-1.3c (3): adding a program member is an owner action that needs a fresh authenticator code. */
export function InviteMemberModal({ opened, onClose, organizationId, programsList, onInvited }: InviteMemberModalProps) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("TRIAGER");
  const [programSlug, setProgramSlug] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ response: MemberInviteResponse; email: string; role: string } | null>(null);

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
      setResult({ response, email: target, role });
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
      title={result ? (result.response.directAccepted ? "Added" : "Invited") : "Add someone to a program"}
      centered

    >
      {result ? (
        <Stack gap={18}>
          {result.response.directAccepted ? (
            <Note kind="ok" title={`${result.email} was added.`}>{result.role === "RESEARCHER" ? "They can open this program and report to it now." : "They can open this program once their key is registered. Older reports have to be sealed again for them."}</Note>
          ) : (
            <>
              <Note kind={result.response.smtpSent ? "ok" : "wait"} title={result.response.smtpSent ? `We emailed ${result.email}.` : `Send ${result.email} this link.`}>
                {result.response.smtpSent ? "They join when they open the link and sign in with that address." : "The email could not be sent right now. They join when they open the link and sign in with that address."}
              </Note>
              {result.response.onboardingUrl && <InviteLink url={result.response.onboardingUrl} />}
            </>
          )}
          <div className="u-row">
            <Button kind="quiet" onClick={reset}>Add another</Button>
            <Button onClick={close}>Done</Button>
          </div>
        </Stack>
      ) : (
        <form onSubmit={submit}>
          <Stack gap={18}>
            <TextInput label="Email" placeholder="name@example.com" required type="email" value={email}
              disabled={sending} onChange={(e) => setEmail(e.currentTarget.value)}
              description="If they have no account yet, they get a link to join with." />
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
              <Button type="submit" disabled={sending || programsList.length === 0}>{role === "RESEARCHER" ? "Invite researcher" : "Add to program"}</Button>
            </div>
          </Stack>
        </form>
      )}
    </Modal>
  );
}
