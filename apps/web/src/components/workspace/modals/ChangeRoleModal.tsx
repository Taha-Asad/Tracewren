"use client";

import { useState } from "react";
import { Modal, Select, Stack } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { PROGRAM_ROLES } from "../roles";
import { StepUpCodeInput } from "../StepUpCodeInput";
import type { ProgramRole, TriageMemberItem } from "../types";
import { changeRoleApi } from "../workspace-actions";

function Form({ member, organizationId, isOwner, onClose, onChanged }: { member: TriageMemberItem; organizationId: string; isOwner: boolean; onClose: () => void; onChanged: () => Promise<void> }) {
  const admin = member.role === "ORG_ADMIN";
  const was = { program: member.programRole ?? "TRIAGER", org: admin ? "ORG_ADMIN" : "ORG_DEFENDER" } as const;
  const [programRole, setProgramRole] = useState<ProgramRole>(was.program);
  const [orgRole, setOrgRole] = useState<"ORG_ADMIN" | "ORG_DEFENDER">(was.org);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    const change = { ...(programRole !== was.program ? { programRole } : {}), ...(orgRole !== was.org ? { organizationRole: orgRole } : {}) };
    if (Object.keys(change).length === 0) return setError("Choose a different role first.");
    setBusy(true);
    setError(null);
    try {
      await changeRoleApi({ organizationId, defenderId: member.id, change, totpCode: code });
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The role was not changed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} noValidate>
      <Stack gap={18}>
        <Select label={`In ${member.programName}`} data={PROGRAM_ROLES} value={programRole} onChange={(v) => setProgramRole((v ?? was.program) as ProgramRole)} allowDeselect={false} disabled={busy} />
        {isOwner && member.role !== "ORG_OWNER" && <Select label="In the whole workspace" data={[{ value: "ORG_DEFENDER", label: "Defender: works on reports" }, { value: "ORG_ADMIN", label: "Admin: also manages people and programs" }]} value={orgRole} onChange={(v) => setOrgRole(v === "ORG_ADMIN" ? "ORG_ADMIN" : "ORG_DEFENDER")} allowDeselect={false} disabled={busy} />}
        <StepUpCodeInput value={code} onChange={setCode} disabled={busy} />
        {error && <Note kind="bad" title="Nothing was changed">{error}</Note>}
        <div className="u-row"><Button kind="plain" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>Save role</Button></div>
      </Stack>
    </form>
  );
}

/** G-12: what someone may do in a program and, for the owner, in the workspace. Their key and access stay as they are. */
export function ChangeRoleModal({ member, ...props }: { member: TriageMemberItem | null; organizationId: string; isOwner: boolean; onClose: () => void; onChanged: () => Promise<void> }) {
  return <Modal opened={member !== null} onClose={props.onClose} title={`Change the role of ${member?.name ?? "this person"}`} centered>{member && <Form key={member.id} member={member} {...props} />}</Modal>;
}
