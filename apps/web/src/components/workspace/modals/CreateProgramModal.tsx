"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Modal, Select, Stack, Textarea, TextInput } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { REPO_RE, RepositoryField, useRepositories } from "../github/RepositoryField";
import { BannerField, type BannerChoice } from "./BannerField";
import { createProgramApi, saveBannerApi } from "../workspace-actions";
import { StepUpCodeInput } from "../StepUpCodeInput";
import type { ProgramItem } from "../types";

export interface CreateProgramModalProps {
  opened: boolean;
  onClose: () => void;
  organizationId: string;
  /** Called with the program exactly as the server stored it. */
  onCreated: (program: ProgramItem, /** Why the banner is missing, if it is. */ bannerProblem?: string) => void;
}

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/;

function lines(text: string): string[] {
  return text.split("\n").map((l) => l.trim()).filter(Boolean);
}

/**
 * FR-2.4 / FR-1.3c (1): creates a disclosure program with structured IN_SCOPE / OUT_OF_SCOPE tables.
 * Activation is a privileged owner action, so the server requires a fresh authenticator code.
 */
export function CreateProgramModal({ opened, onClose, organizationId, onCreated }: CreateProgramModalProps) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [visibility, setVisibility] = useState<"PUBLIC" | "INVITE_ONLY">("PUBLIC");
  const [inScope, setInScope] = useState("");
  const [outOfScope, setOutOfScope] = useState("");
  const [policy, setPolicy] = useState("");
  const [typedRepo, setTypedRepo] = useState<string | null>(null);
  const [banner, setBanner] = useState<BannerChoice>(undefined);
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const repositories = useRepositories(organizationId, opened);
  // Starts at the repository from Settings until somebody chooses another one.
  const repository = typedRepo ?? repositories.defaultRepository ?? "";

  const reset = () => {
    setName(""); setSlug(""); setVisibility("PUBLIC"); setInScope(""); setOutOfScope(""); setPolicy(""); setTypedRepo(null); setBanner(undefined); setCode(""); setError(null);
  };
  const close = () => {
    if (submitting) return;
    reset();
    onClose();
  };

  const submit = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    setError(null);
    if (!SLUG_RE.test(slug)) {
      setError("The address must be 3–60 lowercase letters, digits or hyphens, starting and ending with a letter or digit.");
      return;
    }
    if (lines(inScope).length === 0) {
      setError("List at least one in-scope asset so researchers know what they may test.");
      return;
    }
    if (repositories.connected !== false && !REPO_RE.test(repository.trim())) {
      setError("Choose the repository its fixes come from.");
      return;
    }
    setSubmitting(true);
    try {
      const program = await createProgramApi({
        name: name.trim(),
        slug,
        visibility,
        inScope: lines(inScope),
        outOfScope: lines(outOfScope),
        safeHarborPolicy: policy.trim(),
        ...(repositories.connected !== false ? { repository: repository.trim() } : {}),
        organizationId,
        totpCode: code,
      });
      // The program exists from here on, so a banner that fails must not look like a program that failed.
      const bannerProblem = banner ? await saveBannerApi(organizationId, program.id, banner).then(() => undefined, (err: unknown) => (err instanceof Error ? err.message : "The banner was not saved.")) : undefined;
      onCreated(program, bannerProblem);
      reset();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The program was not created.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={close}
      title="New program"
      centered
      size="lg"
    >
      <form onSubmit={submit}>
        <Stack gap={18}>
          <TextInput label="Program name" placeholder="Mobile apps and API" required value={name} disabled={submitting}
            onChange={(e) => setName(e.currentTarget.value)} />
          <TextInput
            label="Program address"
            description="Used in the public page URL: /programs/your-address"
            placeholder="mobile-api"
            required
            value={slug}
            disabled={submitting}
            onChange={(e) => setSlug(e.currentTarget.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
          />
          <BannerField name={name} value={banner} onChange={setBanner} disabled={submitting} />
          <RepositoryField repositories={repositories} value={repository} onChange={setTypedRepo} disabled={submitting} />
          <Select
            label="Visibility"
            data={[
              { label: "Public: anyone can find it", value: "PUBLIC" },
              { label: "Invite only: not listed publicly", value: "INVITE_ONLY" },
            ]}
            value={visibility}
            disabled={submitting}
            onChange={(v) => setVisibility(v === "INVITE_ONLY" ? "INVITE_ONLY" : "PUBLIC")}
          />
          <Textarea label="In scope (one asset per line)" placeholder={"api.example.com\nhttps://app.example.com"} required autosize minRows={3}
            value={inScope} disabled={submitting} onChange={(e) => setInScope(e.currentTarget.value)} />
          <Textarea label="Out of scope (one per line)" placeholder={"Third-party services\nDenial of service testing"} autosize minRows={2}
            value={outOfScope} disabled={submitting} onChange={(e) => setOutOfScope(e.currentTarget.value)} />
          <Textarea label="Safe harbor and rules (optional)" description={<>Shown on the public program page. Leave empty for the <Link href="/safe-harbor" target="_blank">standard terms</Link>.</>}
            autosize minRows={2} value={policy} disabled={submitting} onChange={(e) => setPolicy(e.currentTarget.value)} />
          <StepUpCodeInput value={code} onChange={setCode} disabled={submitting}
            description="You become its first defender, so you can read its reports. Add teammates under People." />
          {error && <Note kind="bad" title="The program was not created">{error}</Note>}
          <div className="u-row">
            <Button kind="plain" onClick={close} disabled={submitting}>Cancel</Button>
            <Button type="submit" disabled={submitting || repositories.loading}>Create program</Button>
          </div>
        </Stack>
      </form>
    </Modal>
  );
}
