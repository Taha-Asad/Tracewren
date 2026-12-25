"use client";

import { useEffect, useState } from "react";
import { Drawer, Textarea } from "@mantine/core";
import { Note, Pairs } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { loadReportKeyring } from "@/lib/keyring";
import { computeUtf8Sha256Hex, encryptForRecipients } from "@/lib/openpgp-v6";
import { CommitList, REPO_RE } from "../github/CommitList";
import { fetchServerGithubConfig } from "../storage";
import type { ReportItem } from "../types";
import { executeGitHubCommitVerification, type GitHubCommitData } from "../workspace-actions";
import { proposeFix, serverId } from "./report-actions";
import styles from "./report.module.css";

const PLAIN_LIMIT = 163_840; // FR-6.3: 160 KiB before sealing
const SEALED_LIMIT = 262_144; // FR-6.3: 256 KiB after sealing
const SHA_RE = /^[0-9a-f]{40}$/i;

export async function sealConfiguration(report: ReportItem, organizationId: string, text: string, notes: string) {
  const plaintext = text.trim();
  if (!plaintext) throw new Error("Paste the configuration that fixes the problem.");
  if (new TextEncoder().encode(plaintext).length > PLAIN_LIMIT) throw new Error("The configuration is larger than 160 KiB. Paste only the part that changed.");
  const { publicKeys } = await loadReportKeyring(organizationId, serverId(report));
  // The fingerprint is of the plain text, so a reader can check what they opened (FR-6.3).
  const configHash = await computeUtf8Sha256Hex(plaintext);
  const sealed = await encryptForRecipients({ plaintext, recipientPublicKeysArmored: publicKeys });
  if (new TextEncoder().encode(sealed.armored).length > SEALED_LIMIT) throw new Error("The sealed configuration is larger than 256 KiB. Paste only the part that changed.");
  const sealedNotes = notes.trim() ? await encryptForRecipients({ plaintext: notes.trim(), recipientPublicKeysArmored: publicKeys }) : null;
  return { evidenceType: "CONFIG_INFRASTRUCTURE" as const, configHash, configArtifactCiphertext: sealed.armored, remediationNotesCiphertext: sealedNotes?.armored };
}

function FixForm({ report, organizationId, tried, onDone }: { report: ReportItem; organizationId: string; tried: string[]; onDone: () => void }) {
  const [kind, setKind] = useState<"commit" | "config">("commit");
  const [repo, setRepo] = useState("");
  const [branch, setBranch] = useState("main");
  const [connected, setConnected] = useState<string | null>(null);
  const [sha, setSha] = useState("");
  const [token, setToken] = useState("");
  const [checked, setChecked] = useState<GitHubCommitData | null>(null);
  const [config, setConfig] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void fetchServerGithubConfig(organizationId).then((cfg) => {
      if (!live) return;
      if (cfg?.selectedRepo) setRepo(cfg.selectedRepo);
      if (cfg?.selectedBranch) setBranch(cfg.selectedBranch);
      setConnected(cfg?.hasToken && cfg.selectedRepo ? cfg.selectedRepo : "");
    });
    return () => { live = false; };
  }, [organizationId]);

  const change = <T,>(set: (v: T) => void) => (v: T) => { setChecked(null); setError(null); set(v); };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (kind === "config") {
        await proposeFix(report, await sealConfiguration(report, organizationId, config, notes));
        return onDone();
      }
      if (!checked) {
        const result = await executeGitHubCommitVerification({ repoName: repo, commitSha: sha, targetBranch: branch, tokenOverride: token || undefined, organizationId });
        if (!result.verified || !result.data) throw new Error(result.error || result.feedback);
        setChecked(result.data);
        return;
      }
      await proposeFix(report, { commitSha: checked.sha || sha, targetBranch: branch, repoName: repo, githubToken: token || undefined });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The fix was not linked.");
    } finally {
      setBusy(false);
    }
  };

  const can = kind === "config" ? Boolean(config.trim()) : REPO_RE.test(repo) && SHA_RE.test(sha);
  return (
    <div className={styles.stack}>
      <div className="u-seg" style={{ justifySelf: "start" }}><button type="button" aria-pressed={kind === "commit"} onClick={() => { setKind("commit"); setError(null); }}>A commit</button><button type="button" aria-pressed={kind === "config"} onClick={() => { setKind("config"); setError(null); }}>A configuration</button></div>
      {kind === "commit" ? (
        connected !== null ? <CommitList organizationId={organizationId} report={report} connected={connected} repo={repo} onRepo={change(setRepo)} branch={branch} onBranch={change(setBranch)} sha={sha} onSha={change(setSha)} token={token} onToken={change(setToken)} tried={tried} /> : <p role="status">Opening your repository settings</p>
      ) : (
        <>
          <Note kind="info" title="GitHub does not check this.">Use it for a change that has no commit, such as a firewall rule. It is sealed and recorded, and the retest shows whether it works. If you changed code, choose A commit.</Note>
          <Textarea label="The configuration that fixes it" description="A firewall rule, a policy or a server setting. Sealed on this device, up to 160 KiB." autosize minRows={8} maxRows={18} value={config} onChange={(e) => setConfig(e.currentTarget.value)} spellCheck={false} />
          <Textarea label="Note for the team (optional)" autosize minRows={2} value={notes} onChange={(e) => setNotes(e.currentTarget.value)} />
        </>
      )}
      {checked && (
        <Note kind="ok" title="GitHub has this commit on the release branch.">
          <Pairs rows={[["Commit", <span key="s" className="u-mono">{checked.shortSha}</span>], ["Message", checked.message.split("\n")[0]], ["Author", checked.authorName], ["Signature", checked.gpgVerified ? "Signed, checked by GitHub" : "Not signed"]]} />
        </Note>
      )}
      {error && <Note kind="bad" title={checked || kind === "config" ? "The fix was not linked" : "This commit did not pass the check"}>{error}</Note>}
      <div className="u-row"><Button size="lg" disabled={busy || !can} onClick={() => void submit()}>{busy ? "Working" : kind === "config" ? "Seal and link this fix" : checked ? "Link this fix" : "Check this commit"}</Button></div>
    </div>
  );
}

export function FixDrawer({ opened, onClose, ...props }: { opened: boolean; onClose: () => void; report: ReportItem; organizationId: string; tried: string[]; onDone: () => void }) {
  return <Drawer opened={opened} onClose={onClose} position="right" size="lg" title="What fixed it?">{opened && <FixForm {...props} />}</Drawer>;
}
