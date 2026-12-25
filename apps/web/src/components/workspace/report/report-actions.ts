import { loadReportKeyring } from "@/lib/keyring";
import { encryptForRecipients } from "@/lib/openpgp-v6";
import { encryptReportNote } from "@/lib/report-crypto";
import { fetchDiscussionEncryptionTargets, fetchServerRemediation, postServerDiscussion, postServerRemediation, transitionServerReportState } from "../storage";
import type { DiscussionMessageItem, ReportItem } from "../types";

export interface Remediation {
  id: string;
  attemptNo: number;
  status: string;
  evidenceType?: string | null;
  commitSha?: string | null;
  targetBranch?: string | null;
  verifiedBranchHeadSha?: string | null;
  /** Set, true or false, only when the server asked GitHub about the commit. */
  githubSignatureVerified?: boolean | null;
  deploymentEnv?: string | null;
  deployedVersion?: string | null;
  deployedAt?: string | null;
  configHash?: string | null;
  configArtifactCiphertext?: string | null;
  remediationNotesCiphertext?: string | null;
  createdAt?: string | null;
  /** Every attempt so far, newest first, on the newest attempt only. */
  attempts?: Remediation[];
}

export type FixEvidence =
  | { commitSha: string; targetBranch?: string; /** Where the server looks for the commit when it checks it again. */ repoName: string; githubToken?: string }
  | { evidenceType: "CONFIG_INFRASTRUCTURE"; configHash: string; configArtifactCiphertext: string; remediationNotesCiphertext?: string };

export interface InternalVerificationAttestation {
  outcome: "PASS" | "FAIL";
  environment: string;
  notes: string;
  testerName: string;
  evidenceLog: string;
  verifierAuthoredFix: boolean;
}

export function serverId(report: ReportItem): string {
  if (!report.uuid) throw new Error("This report has not been saved on the server yet.");
  return report.uuid;
}

/** FR-5.2: seals a message for its lane. The researcher lane needs the researcher's key and fails without it. */
export async function sendReportMessage(p: { report: ReportItem; organizationId: string; lane: DiscussionMessageItem["lane"]; text: string }): Promise<DiscussionMessageItem> {
  const id = serverId(p.report);
  const targets = await fetchDiscussionEncryptionTargets(id, p.organizationId);
  const keyring = await loadReportKeyring(p.organizationId, id);
  const recipients = [...keyring.publicKeys];
  if (p.lane === "RESEARCHER_ORG") {
    if (!targets.guestPublicKey) throw new Error("This report has no researcher key on file, so the researcher could not read your message. It was not sent.");
    recipients.push(targets.guestPublicKey);
  }
  const sealed = await encryptForRecipients({ plaintext: p.text.trim(), recipientPublicKeysArmored: recipients });
  return postServerDiscussion(id, { content: sealed.armored, recipientSetVersion: keyring.recipientSetVersion, lane: p.lane });
}

/** FR-6.1a: numbers a new attempt on the accepted report, then moves it to FIX_PROPOSED. */
export async function proposeFix(report: ReportItem, evidence: FixEvidence): Promise<void> {
  const id = serverId(report);
  await postServerRemediation(id, { ...evidence });
  await transitionServerReportState(id, "FIX_PROPOSED");
}

/** FR-6.1b and FR-6.1c: records where the active attempt runs, then asks for a retest of exactly that attempt. */
export async function askForRetest(report: ReportItem, fix: Remediation, where: { deploymentEnv: string; deployedVersion: string }): Promise<void> {
  const id = serverId(report);
  if (!where.deploymentEnv || !where.deployedVersion.trim()) throw new Error("Say where the fix is running and which version it is.");
  const saved = await postServerRemediation(id, {
    status: "DEPLOYED",
    ...(fix.commitSha ? { commitSha: fix.commitSha, targetBranch: fix.targetBranch || undefined } : {}),
    deploymentEnv: where.deploymentEnv,
    deployedVersion: where.deployedVersion.trim(),
  });
  await transitionServerReportState(id, "RETEST_PENDING", { remediationRecordId: String(saved.id || "") });
}

/** FR-6.1d: returns the report to ACCEPTED with a reason only the team can open. The server supersedes the attempt in the same transaction. */
export async function cancelFix(report: ReportItem, organizationId: string, reason: string): Promise<void> {
  const id = serverId(report);
  if (!reason.trim()) throw new Error("Say why the fix is cancelled.");
  const note = await encryptReportNote({ reportId: id, organizationId, audience: "internal", plaintext: reason });
  await transitionServerReportState(id, "ACCEPTED", { auditJustificationCiphertext: note.armored });
}

/** FR-7.2 / FR-7.4: the team's own test of the deployed attempt, with notes sealed for the team and the researcher. */
export async function recordInternalVerification(report: ReportItem, organizationId: string, att: InternalVerificationAttestation): Promise<void> {
  const id = serverId(report);
  const fix = await fetchServerRemediation(id);
  if (!fix || fix.status !== "DEPLOYED" || typeof fix.id !== "string") throw new Error("No live fix is waiting to be tested on this report.");
  const [targets, keyring] = await Promise.all([fetchDiscussionEncryptionTargets(id, organizationId), loadReportKeyring(organizationId, id)]);
  const plaintext = [
    `Outcome: ${att.outcome}`,
    `Verified by: ${att.testerName}`,
    `Environment: ${att.environment}`,
    `Verifier wrote or reviewed the fix: ${att.verifierAuthoredFix ? "yes" : "no"}`,
    "",
    att.notes,
    ...(att.evidenceLog.trim() ? ["", "Evidence:", att.evidenceLog] : []),
  ].join("\n");
  const sealed = await encryptForRecipients({ plaintext, recipientPublicKeysArmored: targets.guestPublicKey ? [...keyring.publicKeys, targets.guestPublicKey] : keyring.publicKeys });
  const pass = att.outcome === "PASS";
  await transitionServerReportState(id, pass ? "VERIFIED_INTERNAL" : "ACCEPTED", {
    remediationRecordId: fix.id,
    verificationNotesCiphertext: sealed.armored,
    ...(pass ? { verifierAuthoredFix: att.verifierAuthoredFix } : {}),
  });
}
