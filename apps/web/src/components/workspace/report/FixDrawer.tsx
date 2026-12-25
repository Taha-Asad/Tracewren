"use client";

import { useEffect, useRef, useState } from "react";
import { Drawer, Textarea } from "@mantine/core";
import { formatBytes } from "@/components/workspace/quota/quota-api";
import { Note, Pairs } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { FilePick } from "@/components/ui/FilePick";
import { Icon } from "@/components/ui/Icon";
import { MAX_FILE_BYTES } from "@/lib/attachments-client";
import { loadReportKeyring } from "@/lib/keyring";
import { computeUtf8Sha256Hex, encryptForRecipients } from "@/lib/openpgp-v6";
import { CommitList } from "../github/CommitList";
import { fetchServerGithubConfig } from "../storage";
import type { ReportItem } from "../types";
import { checkCommitApi, type GitHubCommitData } from "../workspace-actions";
import { proposeFix, serverId } from "./report-actions";
import styles from "./report.module.css";
import { addTeamFile } from "./team-files";

const PLAIN_LIMIT = 163_840; // FR-6.3: 160 KiB before sealing
const SEALED_LIMIT = 262_144; // FR-6.3: 256 KiB after sealing
const MAX_PROOFS = 5; // DEC-048, the same limit as on the server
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

interface FormProps { report: ReportItem; organizationId: string; tried: string[]; onDone: () => void }

function CommitForm({ report, organizationId, tried, onDone, onNotCommit }: FormProps & { onNotCommit: () => void }) {
  const [branch, setBranch] = useState("");
  const [connected, setConnected] = useState<boolean | null>(null);
  const [sha, setSha] = useState("");
  const [checked, setChecked] = useState<GitHubCommitData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void fetchServerGithubConfig(organizationId).then((cfg) => {
      if (live) setConnected(Boolean(cfg?.hasToken && cfg.selectedRepo));
    });
    return () => { live = false; };
  }, [organizationId]);

  const change = <T,>(set: (v: T) => void) => (v: T) => { setChecked(null); setError(null); set(v); };
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (!checked) {
        setChecked(await checkCommitApi({ organizationId, reportId: serverId(report), commitSha: sha, targetBranch: branch || undefined }));
        return;
      }
      await proposeFix(report, { commitSha: checked.sha || sha, targetBranch: checked.targetBranch });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The fix was not linked.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.stack}>
      <p className="u-soft">Choose the commit that fixes it. GitHub is asked whether it is really on your release branch.</p>
      <div className={styles.otherWay}>
        <div><strong>Was it not a commit?</strong><p className="u-sm u-soft">A firewall rule or a server setting, for example. You will be asked for proof of the change.</p></div>
        <Button kind="quiet" disabled={busy} onClick={onNotCommit}>It was a configuration change</Button>
      </div>
      {connected !== null ? <CommitList organizationId={organizationId} report={report} connected={connected} branch={branch} onBranch={change(setBranch)} sha={sha} onSha={change(setSha)} tried={tried} /> : <p role="status">Opening your repository settings</p>}
      {checked && (
        <Note kind="ok" title="GitHub has this commit on the release branch.">
          <Pairs rows={[["Repository", checked.repoUrl.replace("https://github.com/", "")], ["Commit", <span key="s" className="u-mono">{checked.shortSha}</span>], ["Message", checked.message.split("\n")[0]], ["Author", checked.authorName], ["Signature", checked.gpgVerified ? "Signed, checked by GitHub" : "Not signed"]]} />
        </Note>
      )}
      {error && <Note kind="bad" title={checked ? "The fix was not linked" : "This commit did not pass the check"}>{error}</Note>}
      {connected && <div className="u-row"><Button size="lg" busy={busy} disabled={busy || !SHA_RE.test(sha)} onClick={() => void submit()}>{busy ? "Working" : checked ? "Link this fix" : "Check this commit"}</Button></div>}
    </div>
  );
}

/** FR-6.3 and DEC-048: nobody outside can check a configuration, so it needs proof files, and those stay with the team. */
function ConfigurationForm({ report, organizationId, onDone, onBack }: FormProps & { onBack: () => void }) {
  const [config, setConfig] = useState("");
  const [notes, setNotes] = useState("");
  const [proofs, setProofs] = useState<File[]>([]);
  const [badFile, setBadFile] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Files already stored by a try that failed later, so trying again does not send them twice. */
  const stored = useRef(new Map<File, string>());

  const pick = (file: File | null) => {
    if (!file) return;
    if (file.size === 0) return setBadFile(`${file.name} is empty.`);
    if (file.size > MAX_FILE_BYTES) return setBadFile(`${file.name} is larger than 25 MiB.`);
    setBadFile(null);
    setProofs((all) => (all.some((f) => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified) ? all : [...all, file]));
  };
  const submit = async () => {
    setError(null);
    setStep("Sealing");
    try {
      const evidence = await sealConfiguration(report, organizationId, config, notes);
      const proofAttachmentIds: string[] = [];
      for (const [i, file] of proofs.entries()) {
        setStep(`Sending proof ${i + 1} of ${proofs.length}`);
        const id = stored.current.get(file) ?? await addTeamFile(report, organizationId, file, "FIX_PROOF");
        stored.current.set(file, id);
        proofAttachmentIds.push(id);
      }
      setStep("Linking");
      try {
        await proposeFix(report, { ...evidence, proofAttachmentIds });
      } catch (err) {
        // The files may already belong to the attempt that was saved, so another try sends them again.
        stored.current.clear();
        throw err;
      }
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The fix was not linked.");
    } finally {
      setStep(null);
    }
  };

  const busy = step !== null;
  return (
    <div className={styles.stack}>
      <div><Button kind="plain" icon="back" disabled={busy} onClick={onBack}>Back to commits</Button></div>
      <Note kind="wait" title="GitHub cannot check this, so proof is required.">Only your team can open the proof and what you write here. The researcher only sees that there is a fix, and tests it once it is live.</Note>
      <Textarea label="What was changed" description="Paste the rule, policy or setting. Sealed on this device, up to 160 KiB." required autosize minRows={6} maxRows={18} value={config} disabled={busy} onChange={(e) => setConfig(e.currentTarget.value)} spellCheck={false} />
      {proofs.length > 0 && (
        <ul className={styles.proofs} aria-label="Proof to add">
          {proofs.map((f) => (
            <li key={`${f.name} ${f.lastModified} ${f.size}`}><Icon name="file" /><span className="u-break">{f.name}<small>{formatBytes(f.size)}</small></span><button type="button" className="u-iconbtn" aria-label={`Remove ${f.name}`} disabled={busy} onClick={() => setProofs((all) => all.filter((x) => x !== f))}><Icon name="x" size={18} /></button></li>
          ))}
        </ul>
      )}
      {proofs.length < MAX_PROOFS && !busy && <FilePick label={proofs.length ? "More proof (optional)" : "Proof of the change (required)"} hint="A screenshot, an export or a log. Up to 25 MiB." file={null} onPick={pick} error={badFile} inputLabel="Proof of the change" />}
      <Textarea label="Note for the team (optional)" autosize minRows={2} value={notes} disabled={busy} onChange={(e) => setNotes(e.currentTarget.value)} />
      {error && <Note kind="bad" title="The fix was not linked">{error}</Note>}
      <div className="u-row"><Button size="lg" busy={busy} disabled={busy || !config.trim() || proofs.length === 0} onClick={() => void submit()}>{step ?? "Link this configuration change"}</Button>{!busy && (!config.trim() || proofs.length === 0) && <span className="u-sm u-soft">{config.trim() ? "Add at least one proof file." : "Say what was changed and add proof."}</span>}</div>
    </div>
  );
}

export function FixDrawer({ opened, onClose, ...props }: { opened: boolean; onClose: () => void } & FormProps) {
  const [configuration, setConfiguration] = useState(false);
  // Opened again, it always starts with the commits.
  const leave = (then: () => void) => () => { setConfiguration(false); then(); };
  const form = { ...props, onDone: leave(props.onDone) };
  return (
    <Drawer opened={opened} onClose={leave(onClose)} position="right" size="lg" title={configuration ? "Which configuration fixed it?" : "Which commit fixed it?"}>
      {opened && (configuration ? <ConfigurationForm {...form} onBack={() => setConfiguration(false)} /> : <CommitForm {...form} onNotCommit={() => setConfiguration(true)} />)}
    </Drawer>
  );
}
