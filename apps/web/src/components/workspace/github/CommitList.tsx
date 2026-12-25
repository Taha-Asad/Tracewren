"use client";

import { useCallback, useEffect, useState } from "react";
import { PasswordInput, TextInput } from "@mantine/core";
import { Figure } from "@/components/figures/Figure";
import { Note, StatePanel } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { orgRequest } from "@/lib/api-client";
import type { ReportItem } from "../types";
import styles from "../report/report.module.css";
import { LoadingLine } from "@/components/ui/Loading";

export const REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

function dayOf(iso: string): string {
  const day = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (day.toDateString() === today.toDateString()) return "Today";
  if (day.toDateString() === yesterday.toDateString()) return "Yesterday";
  return day.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

export interface CommitListProps {
  organizationId: string;
  report: ReportItem;
  /** The repository an owner connected in Settings, or empty when there is none. */
  connected: string;
  repo: string;
  onRepo: (repo: string) => void;
  branch: string;
  onBranch: (branch: string) => void;
  sha: string;
  onSha: (sha: string) => void;
  /** Held for this dialog only, to check a commit in another private repository. Never stored. */
  token: string;
  onToken: (token: string) => void;
  /** Commits a failed attempt already used (FR-6.2c.2). */
  tried?: string[];
}

interface CommitRow { sha: string; message: string; authorName: string; committedAt: string | null }

/** FR-6.2c: recent commits to pick from. The list is a convenience; the server still checks the chosen commit. */
export function CommitList({ organizationId, report, connected, repo, onRepo, branch, onBranch, sha, onSha, token, onToken, tried = [] }: CommitListProps) {
  const [draftRepo, setDraftRepo] = useState(repo);
  const [draftBranch, setDraftBranch] = useState(branch);
  const [state, setState] = useState<{ key: string; commits: CommitRow[]; page: number; more: boolean; error: string | null }>({ key: "", commits: [], page: 0, more: false, error: null });
  const [loadingMore, setLoadingMore] = useState(false);
  const reportId = report.uuid ?? "";
  const ready = Boolean(connected && reportId);
  const key = `${connected}@${branch}`;

  const fetchPage = useCallback((page: number) => orgRequest<{ commits: CommitRow[]; hasMore: boolean }>(
    organizationId,
    `/api/v1/organizations/${encodeURIComponent(organizationId)}/github/commits?${new URLSearchParams({ reportId, branch, page: String(page) })}`,
    {},
    "The commits could not be listed",
  ), [organizationId, reportId, branch]);

  useEffect(() => {
    if (!ready) return;
    let live = true;
    fetchPage(1).then(
      (r) => { if (live) setState({ key, commits: r.commits ?? [], page: 1, more: r.hasMore === true, error: null }); },
      (err: unknown) => { if (live) setState({ key, commits: [], page: 0, more: false, error: err instanceof Error ? err.message : "GitHub could not be reached." }); },
    );
    return () => { live = false; };
  }, [ready, key, fetchPage]);

  const older = async () => {
    setLoadingMore(true);
    try {
      const next = await fetchPage(state.page + 1);
      setState((s) => (s.key === key ? { ...s, page: s.page + 1, commits: [...s.commits, ...next.commits.filter((c) => !s.commits.some((o) => o.sha === c.sha))], more: next.hasMore === true } : s));
    } catch (err) {
      setState((s) => ({ ...s, error: err instanceof Error ? err.message : "Older commits could not be loaded." }));
    } finally {
      setLoadingMore(false);
    }
  };

  const loading = ready && state.key !== key;
  const commits = state.key === key ? state.commits : [];
  const days = commits.reduce<Array<{ day: string; items: CommitRow[] }>>((acc, c) => {
    const day = c.committedAt ? dayOf(c.committedAt) : "No date";
    const last = acc[acc.length - 1];
    if (last?.day === day) last.items.push(c); else acc.push({ day, items: [c] });
    return acc;
  }, []);

  return (
    <div className={styles.commits}>
      {ready ? (
        <div className={styles.pair}>
          <div><h3>Repository</h3><p className="u-mono u-break">{connected}</p></div>
          <TextInput label="Release branch" value={draftBranch} onChange={(e) => setDraftBranch(e.currentTarget.value)} onBlur={() => onBranch(draftBranch.trim() || "main")} spellCheck={false} />
        </div>
      ) : <Note kind="info" title="No repository is connected yet.">An owner can connect one in <a href="/settings#github">Settings</a>, and recent commits are listed here. Until then, name the repository and paste the commit.</Note>}
      {loading && <LoadingLine>Loading recent commits</LoadingLine>}
      {!loading && state.error && <Note kind="wait" title="The commits could not be listed">{state.error} You can still paste the commit below.</Note>}
      {ready && !loading && !state.error && commits.length === 0 && <StatePanel art={<Figure name="commitMissing" width={200} />} title="No commits on this branch." />}
      {days.map(({ day, items }) => (
        <fieldset key={day} style={{ margin: 0, padding: 0, border: 0 }}>
          <legend className="u-sr">{day}</legend>
          <h3 aria-hidden="true">{day}</h3>
          {items.map((c) => {
            const used = tried.includes(c.sha);
            return (
              <label key={c.sha} className={styles.commit}>
                <input type="radio" name="commit" value={c.sha} checked={sha === c.sha} disabled={used} onChange={() => onSha(c.sha)} />
                <span><b>{c.message}</b><small>{c.authorName}, {c.committedAt ? new Date(c.committedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "no date"}{used ? ". Already tried, and it failed" : c.committedAt && c.committedAt < report.createdAt ? ". Written before the report arrived" : ""}</small></span>
                <span className="u-mono u-soft">{c.sha.slice(0, 7)}</span>
              </label>
            );
          })}
        </fieldset>
      ))}
      {state.more && !loading && <div><Button kind="quiet" disabled={loadingMore} onClick={() => void older()}>{loadingMore ? "Loading" : "Show older commits"}</Button></div>}
      <details open={!ready || undefined}>
        <summary className="u-link" style={{ cursor: "pointer" }}>{ready ? "It is not in the list" : "Name the commit yourself"}</summary>
        <div className={styles.stack} style={{ paddingTop: 10 }}>
          <TextInput label="Repository" placeholder="owner/name" value={draftRepo} onChange={(e) => setDraftRepo(e.currentTarget.value)} onBlur={() => onRepo(draftRepo.trim())} spellCheck={false} error={draftRepo && !REPO_RE.test(draftRepo.trim()) ? "Write it as owner/name" : undefined} />
          {!ready && <TextInput label="Release branch" value={draftBranch} onChange={(e) => setDraftBranch(e.currentTarget.value)} onBlur={() => onBranch(draftBranch.trim() || "main")} spellCheck={false} />}
          <TextInput label="Commit" description="The full 40-character SHA." value={sha} onChange={(e) => onSha(e.currentTarget.value.trim())} spellCheck={false} />
          <PasswordInput label="Read-only token (optional)" description="Only for a private repository that is not connected. Used to check this commit and not saved." value={token} onChange={(e) => onToken(e.currentTarget.value.trim())} autoComplete="off" />
        </div>
      </details>
    </div>
  );
}
