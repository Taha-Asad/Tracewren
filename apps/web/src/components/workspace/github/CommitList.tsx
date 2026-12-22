"use client";

import { useCallback, useEffect, useState } from "react";
import { PasswordInput, TextInput } from "@mantine/core";
import { CommitMissing } from "@/components/art/CommitMissing";
import { Note, StatePanel } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import type { GitHubCommitSummary } from "./types";
import styles from "../report/report.module.css";

export const REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const PAGE = 30;

function dayOf(iso: string): string {
  const day = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (day.toDateString() === today.toDateString()) return "Today";
  if (day.toDateString() === yesterday.toDateString()) return "Yesterday";
  return day.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

export interface CommitListProps {
  repo: string;
  onRepo: (repo: string) => void;
  branch: string;
  onBranch: (branch: string) => void;
  sha: string;
  onSha: (sha: string) => void;
  /** Held for this dialog only, for private repositories. Never stored. */
  token: string;
  onToken: (token: string) => void;
  /** Commits a failed attempt already used (FR-6.2c.2). */
  tried?: string[];
}

/** FR-6.2c: recent commits to pick from. The list is a convenience; the server still checks the chosen commit. */
export function CommitList({ repo, onRepo, branch, onBranch, sha, onSha, token, onToken, tried = [] }: CommitListProps) {
  const [draftRepo, setDraftRepo] = useState(repo);
  const [draftBranch, setDraftBranch] = useState(branch);
  const [state, setState] = useState<{ key: string; commits: GitHubCommitSummary[]; more: boolean; error: string | null }>({ key: "", commits: [], more: false, error: null });
  const [loadingMore, setLoadingMore] = useState(false);
  const ready = REPO_RE.test(repo);
  const key = `${repo}@${branch}@${token ? "t" : ""}`;

  const fetchPage = useCallback(async (page: number): Promise<GitHubCommitSummary[]> => {
    const res = await fetch("/api/github/commits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ repo, branch, page, token: token || undefined }) });
    const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; commits?: GitHubCommitSummary[] } | null;
    if (!res.ok || !data?.ok) throw new Error(data?.error || `GitHub answered with ${res.status}.`);
    return data.commits ?? [];
  }, [repo, branch, token]);

  useEffect(() => {
    if (!ready) return;
    let live = true;
    fetchPage(1).then(
      (commits) => { if (live) setState({ key, commits, more: commits.length === PAGE, error: null }); },
      (err: unknown) => { if (live) setState({ key, commits: [], more: false, error: err instanceof Error ? err.message : "GitHub could not be reached." }); },
    );
    return () => { live = false; };
  }, [ready, key, fetchPage]);

  const older = async () => {
    setLoadingMore(true);
    try {
      const next = await fetchPage(Math.floor(state.commits.length / PAGE) + 1);
      setState((s) => (s.key === key ? { ...s, commits: [...s.commits, ...next.filter((c) => !s.commits.some((o) => o.sha === c.sha))], more: next.length === PAGE } : s));
    } catch (err) {
      setState((s) => ({ ...s, error: err instanceof Error ? err.message : "Older commits could not be loaded." }));
    } finally {
      setLoadingMore(false);
    }
  };

  const loading = ready && state.key !== key;
  const commits = state.key === key ? state.commits : [];
  const days = commits.reduce<Array<{ day: string; items: GitHubCommitSummary[] }>>((acc, c) => {
    const day = dayOf(c.committedAt);
    const last = acc[acc.length - 1];
    if (last?.day === day) last.items.push(c); else acc.push({ day, items: [c] });
    return acc;
  }, []);

  return (
    <div className={styles.commits}>
      <div className={styles.pair}>
        <TextInput label="Repository" placeholder="owner/name" value={draftRepo} onChange={(e) => setDraftRepo(e.currentTarget.value)} onBlur={() => onRepo(draftRepo.trim())} spellCheck={false} error={draftRepo && !REPO_RE.test(draftRepo.trim()) ? "Write it as owner/name" : undefined} />
        <TextInput label="Release branch" value={draftBranch} onChange={(e) => setDraftBranch(e.currentTarget.value)} onBlur={() => onBranch(draftBranch.trim() || "main")} spellCheck={false} />
      </div>
      {!ready && <p className="u-soft">Enter the repository to see its recent commits.</p>}
      {loading && <p role="status">Loading recent commits</p>}
      {!loading && state.error && <Note kind="wait" title="The commits could not be listed">{state.error} If the repository is private, add a read-only token below, or paste the commit.</Note>}
      {ready && !loading && !state.error && commits.length === 0 && <StatePanel art={<CommitMissing width={200} />} title="No commits on this branch." />}
      {days.map(({ day, items }) => (
        <fieldset key={day} style={{ margin: 0, padding: 0, border: 0 }}>
          <legend className="u-sr">{day}</legend>
          <h3 aria-hidden="true">{day}</h3>
          {items.map((c) => {
            const used = tried.includes(c.sha);
            return (
              <label key={c.sha} className={styles.commit}>
                <input type="radio" name="commit" value={c.sha} checked={sha === c.sha} disabled={used} onChange={() => onSha(c.sha)} />
                <span><b>{c.message}</b><small>{c.authorName}, {new Date(c.committedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}{used ? ". Already tried, and it failed" : c.gpgVerified ? ". Signed" : ""}</small></span>
                <span className="u-mono u-soft">{c.shortSha}</span>
              </label>
            );
          })}
        </fieldset>
      ))}
      {state.more && !loading && <div><Button kind="quiet" disabled={loadingMore} onClick={() => void older()}>{loadingMore ? "Loading" : "Show older commits"}</Button></div>}
      <details>
        <summary className="u-link" style={{ cursor: "pointer" }}>It is not in the list</summary>
        <div className={styles.stack} style={{ paddingTop: 10 }}>
          <TextInput label="Commit" description="The full 40-character SHA." value={sha} onChange={(e) => onSha(e.currentTarget.value.trim())} spellCheck={false} />
          <PasswordInput label="Read-only token for a private repository" description="Used only to list and check commits while this is open. It is not saved." value={token} onChange={(e) => onToken(e.currentTarget.value.trim())} autoComplete="off" />
        </div>
      </details>
    </div>
  );
}
