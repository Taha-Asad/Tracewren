"use client";

import { useState } from "react";
import { Modal, Stack, TextInput } from "@mantine/core";
import { generateSlugFromName } from "@/app/workspace/workspace-helpers";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { createWorkspaceApi } from "../workspace-actions";

/** For people who are already signed in. The setup steps for the new workspace follow. */
export function CreateWorkspaceModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState<string | null>(null);
  const [domain, setDomain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const slug = address ?? generateSlugFromName(name);

  const submit = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!name.trim() || !slug) return setError("Enter a name and an address.");
    setBusy(true);
    setError(null);
    try {
      const created = await createWorkspaceApi({ orgName: name.trim(), slug, domain: domain.trim() || undefined });
      window.location.assign(`/onboarding?slug=${encodeURIComponent(created.organizationSlug || created.slug || slug)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The workspace was not created.");
      setBusy(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title="New workspace" centered>
      <form onSubmit={submit} noValidate>
        <Stack gap={18}>
          <p className="u-soft">Each workspace has its own people, keys, programs and history. Nothing is shared between them.</p>
          <TextInput label="Company or team" required value={name} onChange={(e) => setName(e.currentTarget.value)} data-autofocus />
          <TextInput label="Workspace address" description="Lowercase letters, numbers and hyphens." required value={slug} onChange={(e) => setAddress(e.currentTarget.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} spellCheck={false} />
          <TextInput label="Your domain (optional)" description="You prove it is yours in a later step." value={domain} onChange={(e) => setDomain(e.currentTarget.value)} spellCheck={false} />
          {error && <Note kind="bad" title="The workspace was not created">{error}</Note>}
          <div className="u-row"><Button type="submit" size="lg" busy={busy} disabled={busy}>{busy ? "Creating" : "Create workspace"}</Button><Button kind="quiet" size="lg" onClick={onClose} disabled={busy}>Cancel</Button></div>
        </Stack>
      </form>
    </Modal>
  );
}
