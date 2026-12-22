import { encryptForRecipients, parseProgramKeyringArmor } from "@/lib/openpgp-v6";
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
  deploymentEnv?: string | null;
  deployedVersion?: string | null;
  deployedAt?: string | null;
  configHash?: string | null;
  configArtifactCiphertext?: string | null;
  remediationNotesCiphertext?: string | null;
}

export type FixEvidence =
  | { commitSha: string; targetBranch?: string }
  | { evidenceType: "CONFIG_INFRASTRUCTURE"; configHash: string; configArtifactCiphertext: string; remediationNotesCiphertext?: string };

export interface InternalVerificationAttestation {
  outcome: "PASS" | "FAIL";
  environment: string;
  notes: string;
  testerName: string;
  evidenceLog: string;
  verifierAuthoredFix: boolean;
}

function serverId(report: ReportItem): string {
  if (!report.uuid) throw new Error("This report has not been saved on the server yet.");
  return report.uuid;
}

/** The program's current public keys. Fails closed: with no keys nothing is encrypted or sent. */
export async function programKeys(programSlug: string): Promise<{ publicKeys: string[]; recipientSetVersion: number }> {
  if (!programSlug) throw new Error("This report's program is unknown, so its keys cannot be loaded.");
  const res = await fetch(`/api/v1/programs/${encodeURIComponent(programSlug)}/pgp-key.asc`, { credentials: "include" });
  if (!res.ok) throw new Error(`The program's encryption keys could not be loaded (${res.status}).`);
  const keyring = parseProgramKeyringArmor(await res.text());
  if (!keyring.publicKeys.length || !keyring.recipientSetVersion) throw new Error("The program's encryption keyring is incomplete.");
  return { publicKeys: keyring.publicKeys, recipientSetVersion: keyring.recipientSetVersion };
}

/** FR-5.2: seals a message for its lane. The researcher lane needs the researcher's key and fails without it. */
export async function sendReportMessage(p: { report: ReportItem; organizationId: string; userId: string; lane: DiscussionMessageItem["lane"]; text: string }): Promise<DiscussionMessageItem> {
  const id = serverId(p.report);
  const targets = await fetchDiscussionEncryptionTargets(id, p.organizationId);
  const keyring = await programKeys(p.report.programSlug);
  const recipients = [...keyring.publicKeys];
  if (p.lane === "RESEARCHER_ORG") {
    if (!targets.guestPublicKey) throw new Error("This report has no researcher key on file, so the researcher could not read your message. It was not sent.");
    recipients.push(targets.guestPublicKey);
  }
  const sealed = await encryptForRecipients({ plaintext: p.text.trim(), recipientPublicKeysArmored: recipients });
  return postServerDiscussion(id, { content: sealed.armored, recipientSetVersion: keyring.recipientSetVersion, lane: p.lane, userId: p.userId });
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
  const note = await encryptReportNote({ reportId: id, organizationId, programSlug: report.programSlug, audience: "internal", plaintext: reason });
  await transitionServerReportState(id, "ACCEPTED", { auditJustificationCiphertext: note.armored });
}

/** FR-7.2 / FR-7.4: the team's own test of the deployed attempt, with notes sealed for the team and the researcher. */
export async function recordInternalVerification(report: ReportItem, organizationId: string, att: InternalVerificationAttestation): Promise<void> {
  const id = serverId(report);
  const fix = await fetchServerRemediation(id);
  if (!fix || fix.status !== "DEPLOYED" || typeof fix.id !== "string") throw new Error("No live fix is waiting to be tested on this report.");
  const [targets, keyring] = await Promise.all([fetchDiscussionEncryptionTargets(id, organizationId), programKeys(report.programSlug)]);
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
