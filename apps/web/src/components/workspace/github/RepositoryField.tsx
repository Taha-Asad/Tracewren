"use client";

import { useEffect, useState } from "react";
import { Autocomplete } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { LoadingLine } from "@/components/ui/Loading";
import { orgRequest } from "@/lib/api-client";

export const REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

export interface Repositories {
  /** False when no GitHub account is connected in Settings, null while loading or when GitHub did not answer. */
  connected: boolean | null;
  account: string | null;
  defaultRepository: string | null;
  names: string[];
  loading: boolean;
  error: string | null;
}

const EMPTY: Repositories = { connected: null, account: null, defaultRepository: null, names: [], loading: true, error: null };

/** DEC-047: the repositories of the GitHub account connected in Settings, listed by the server while a form is open. */
export function useRepositories(organizationId: string, active: boolean): Repositories {
  const [state, setState] = useState<Repositories & { key: string }>({ ...EMPTY, key: "" });
  useEffect(() => {
    if (!active) return;
    let live = true;
    orgRequest<{ connected: boolean; account: string | null; defaultRepository: string | null; repositories: string[] }>(
      organizationId, `/api/v1/organizations/${encodeURIComponent(organizationId)}/github/repositories`, {}, "The repositories could not be listed",
    ).then(
      (r) => { if (live) setState({ key: organizationId, connected: r.connected === true, account: r.account ?? null, defaultRepository: r.defaultRepository ?? null, names: r.repositories ?? [], loading: false, error: null }); },
      (err: unknown) => { if (live) setState({ ...EMPTY, key: organizationId, loading: false, error: err instanceof Error ? err.message : "GitHub could not be reached." }); },
    );
    return () => { live = false; };
  }, [organizationId, active]);
  return state.key === organizationId ? state : EMPTY;
}

/** Asks where a program's code lives. The server checks the answer against the connected account. */
export function RepositoryField({ repositories, value, onChange, disabled }: { repositories: Repositories; value: string; onChange: (repo: string) => void; disabled?: boolean }) {
  if (repositories.loading) return <LoadingLine>Loading your GitHub repositories</LoadingLine>;
  if (repositories.connected === false) {
    return <Note kind="info" title="No GitHub account is connected.">Connect one in <a href="/settings#github">Settings</a> to choose this program&apos;s repository. Until then no commit can be checked, so only configuration changes can be linked.</Note>;
  }
  return (
    <Autocomplete
      label="Repository"
      description={repositories.error ? `${repositories.error} You can still type it as owner/name.` : `Fixes for this program can only link commits from here. It belongs to ${repositories.account}, the account connected in Settings.`}
      placeholder={`${repositories.account ?? "owner"}/name`}
      data={repositories.names}
      value={value}
      onChange={onChange}
      disabled={disabled}
      maxDropdownHeight={260}
      spellCheck={false}
      error={value.trim() && !REPO_RE.test(value.trim()) ? "Write it as owner/name" : undefined}
    />
  );
}
