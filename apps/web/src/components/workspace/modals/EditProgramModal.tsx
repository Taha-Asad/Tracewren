"use client";

import { useState } from "react";
import { Modal, Select, Stack, Switch, Textarea, TextInput } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { StepUpCodeInput } from "../StepUpCodeInput";
import { REPO_RE, RepositoryField, useRepositories } from "../github/RepositoryField";
import type { ProgramItem } from "../types";
import { updateProgramApi, type ProgramChange } from "../workspace-actions";

const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

function Form({ program, organizationId, onClose, onSaved }: { program: ProgramItem; organizationId: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(program.name);
  const [visibility, setVisibility] = useState(program.visibility);
  const [contact, setContact] = useState(program.contactEmail ?? "");
  const [inScope, setInScope] = useState(program.inScope.join("\n"));
  const [outOfScope, setOutOfScope] = useState(program.outOfScope.join("\n"));
  const [policy, setPolicy] = useState(program.safeHarborPolicy);
  const [typedRepo, setTypedRepo] = useState<string | null>(null);
  const [paused, setPaused] = useState(program.paused === true);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const repositories = useRepositories(organizationId, true);
  // An older program without its own repository is using the one from Settings, so that is what is shown.
  const repository = typedRepo ?? program.repository ?? repositories.defaultRepository ?? "";

  const save = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    // Only what was changed is sent, so somebody else's edit to another field is not undone.
    const change: ProgramChange = {
      ...(name.trim() !== program.name ? { name: name.trim() } : {}),
      ...(visibility !== program.visibility ? { visibility } : {}),
      ...(contact.trim().toLowerCase() !== (program.contactEmail ?? "") ? { contactEmail: contact.trim() } : {}),
      ...(!same(lines(inScope), program.inScope) ? { inScope: lines(inScope) } : {}),
      ...(!same(lines(outOfScope), program.outOfScope) ? { outOfScope: lines(outOfScope) } : {}),
      ...(policy.trim() !== program.safeHarborPolicy.trim() ? { policyMarkdown: policy.trim() } : {}),
      ...(repositories.connected !== false && typedRepo !== null && typedRepo.trim() !== (program.repository ?? "") ? { repository: typedRepo.trim() } : {}),
      ...(paused !== (program.paused === true) ? { paused } : {}),
    };
    if (Object.keys(change).length === 0) return setError("Nothing was changed.");
    if (change.inScope?.length === 0) return setError("List at least one asset that may be tested.");
    if (change.repository !== undefined && !REPO_RE.test(change.repository)) return setError("Choose the repository its fixes come from.");
    setBusy(true);
    setError(null);
    try {
      await updateProgramApi({ organizationId, programId: program.id, change, totpCode: code });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The program was not changed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} noValidate>
      <Stack gap={18}>
        <Switch label="Pause new reports" description="Reports already open keep going, with their deadlines." checked={paused} onChange={(e) => setPaused(e.currentTarget.checked)} disabled={busy} />
        <TextInput label="Program name" value={name} onChange={(e) => setName(e.currentTarget.value)} disabled={busy} maxLength={120} required />
        <RepositoryField repositories={repositories} value={repository} onChange={setTypedRepo} disabled={busy} />
        <Select label="Who can find it" data={[{ label: "Public: anyone can find it", value: "PUBLIC" }, { label: "Invite only: not listed publicly", value: "INVITE_ONLY" }]} value={visibility} onChange={(v) => setVisibility(v === "INVITE_ONLY" ? "INVITE_ONLY" : "PUBLIC")} disabled={busy} allowDeselect={false} />
        <TextInput label="Contact email (optional)" description="Shown on the program page, for questions that are not reports." type="email" value={contact} onChange={(e) => setContact(e.currentTarget.value)} disabled={busy} />
        <Textarea label="In scope (one asset per line)" autosize minRows={3} value={inScope} onChange={(e) => setInScope(e.currentTarget.value)} disabled={busy} required />
        <Textarea label="Out of scope (one per line)" autosize minRows={2} value={outOfScope} onChange={(e) => setOutOfScope(e.currentTarget.value)} disabled={busy} />
        <Textarea label="Safe harbor and rules" autosize minRows={3} maxRows={14} value={policy} onChange={(e) => setPolicy(e.currentTarget.value)} disabled={busy} />
        <StepUpCodeInput value={code} onChange={setCode} disabled={busy} />
        {error && <Note kind="bad" title="Nothing was saved">{error}</Note>}
        <div className="u-row"><Button kind="plain" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>Save changes</Button></div>
      </Stack>
    </form>
  );
}

/** G-11: changes a program's page, scope and rules, or pauses it. Owner or admin, with a fresh code. */
export function EditProgramModal({ program, organizationId, onClose, onSaved }: { program: ProgramItem | null; organizationId: string; onClose: () => void; onSaved: () => Promise<void> }) {
  return <Modal opened={program !== null} onClose={onClose} title={`Edit ${program?.name ?? "program"}`} centered size="lg">{program && <Form key={program.id} program={program} organizationId={organizationId} onClose={onClose} onSaved={onSaved} />}</Modal>;
}
