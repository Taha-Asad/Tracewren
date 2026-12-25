"use client";

import { useCallback, useEffect, useState } from "react";
import { PasswordInput, Stack, TextInput } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { StepUpCodeInput } from "@/components/workspace/StepUpCodeInput";
import { fetchServerGithubConfig, saveServerGithubConfig } from "@/components/workspace/storage";
import { TOTP_CODE_RE } from "@/lib/api-client";
import { LoadingLine } from "@/components/ui/Loading";

interface StoredGithubConfig {
  selectedRepo?: string | null;
  selectedBranch?: string | null;
  hasToken?: boolean;
}

const REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

/**
 * FR-6.4 / FR-1.3c (5): the organization's GitHub access token, used to check that a fix commit exists.
 * Owner only, with a fresh authenticator code. The token is encrypted at rest and never shown again.
 */
export function GithubSettings({ organizationId, isOwner }: { organizationId: string; isOwner: boolean }) {
  const [stored, setStored] = useState<StoredGithubConfig | null | undefined>(undefined);
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("main");
  const [token, setToken] = useState("");
  const [totp, setTotp] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const apply = useCallback((cfg: StoredGithubConfig | null) => {
    setStored(cfg);
    if (cfg?.selectedRepo) setRepo(cfg.selectedRepo);
    if (cfg?.selectedBranch) setBranch(cfg.selectedBranch);
  }, []);
  const load = useCallback(async () => (await fetchServerGithubConfig(organizationId)) as StoredGithubConfig | null, [organizationId]);
  const reload = useCallback(async () => apply(await load()), [apply, load]);

  useEffect(() => {
    let live = true;
    void load().then((cfg) => live && apply(cfg));
    return () => {
      live = false;
    };
  }, [load, apply]);

  const run = async (save: boolean) => {
    if (busy) return;
    if (save) {
      if (!REPO_RE.test(repo.trim())) return setError("Enter the repository as owner/name.");
      if (!token.trim()) return setError("Paste a fine-grained token with read access to the repository's contents.");
    }
    if (!TOTP_CODE_RE.test(totp)) return setError("Enter the 6-digit code from your authenticator app.");
    setBusy(true);
    setError(null);
    try {
      await saveServerGithubConfig(
        organizationId,
        save
          ? { connected: true, token: token.trim(), user: null, selectedRepo: repo.trim(), selectedBranch: branch.trim() || "main" }
          : null,
        totp,
      );
      setNotice(save ? "GitHub connection saved. The token is stored encrypted and will not be shown again." : "GitHub disconnected and the token deleted.");
      setToken("");
      setTotp("");
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The GitHub connection was not saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack gap={18}>
      <div className="u-row">
        <p>Status</p>
        {stored === undefined ? (
          <LoadingLine>Loading</LoadingLine>
        ) : stored?.hasToken ? (
          <span className="u-status">Connected to {stored.selectedRepo || "a repository"}</span>
        ) : (
          <span className="u-status">Not connected</span>
        )}
      </div>
      {error && <Note kind="bad" title="Nothing was changed">{error}</Note>}
      {notice && <Note kind="ok" title={notice} />}
      {!isOwner ? (
        <p className="u-soft">Only the organization owner can change the GitHub connection.</p>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void run(true); }} noValidate>
          <Stack gap={18}>
            <TextInput label="Repository" placeholder="acme/api" value={repo} onChange={(e) => setRepo(e.currentTarget.value)} required />
            <TextInput label="Default branch" value={branch} onChange={(e) => setBranch(e.currentTarget.value)} />
            <PasswordInput
              label="Access token"
              description={stored?.hasToken ? "A token is saved. Paste a token again to save changes." : "Fine-grained token, read-only access to contents."}
              value={token}
              onChange={(e) => setToken(e.currentTarget.value)}
              autoComplete="off"
              required
            />
            <StepUpCodeInput value={totp} onChange={setTotp} />
            <div className="u-row">
              <Button type="submit" disabled={busy}>Save connection</Button>
              {stored?.hasToken && (
                <Button kind="plain" onClick={() => void run(false)} disabled={busy}>
                  Disconnect
                </Button>
              )}
            </div>
          </Stack>
        </form>
      )}
    </Stack>
  );
}
