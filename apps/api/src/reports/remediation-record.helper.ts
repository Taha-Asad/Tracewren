import { BadRequestException, ConflictException, UnprocessableEntityException } from '@nestjs/common';
import { ActorType, Prisma, RemediationStatus, ReportState } from '@prisma/client';
import { createHash } from 'node:crypto';
import type { AuditService } from '../audit/audit.service.js';
import { MAX_FIX_PROOFS } from '../attachments/file-areas.js';
import { validateRemediationEvidence } from '../remediation.helper.js';
import type { CommitProof } from './commit-proof.js';
import { remediationEvidence } from './researcher-actions.js';

/** FR-6.1b deployment environments. */
export const DEPLOYMENT_ENVIRONMENTS = ['Staging', 'Pre-Production', 'Production'] as const;
const OPEN_STATUSES: RemediationStatus[] = [RemediationStatus.PROPOSED, RemediationStatus.DEPLOYED];

export interface RemediationWriteInput {
  attemptNo?: number;
  status?: string;
  evidenceType?: string;
  commitSha?: string;
  targetBranch?: string;
  configHash?: string;
  configArtifactCiphertext?: string;
  remediationNotesCiphertext?: string;
  deploymentEnv?: string;
  deployedVersion?: string;
  proofAttachmentIds?: string[];
}

interface ReportForRemediation {
  id: string;
  state: ReportState | string;
  remediationAttemptNo: number;
  organization: { slug: string };
}

/** Whether this write names a commit or branch that the active attempt does not already hold, so GitHub has to be asked first. */
export function needsCommitProof(body: RemediationWriteInput, active: { commitSha: string | null; targetBranch: string | null } | null): boolean {
  const sha = body.commitSha?.trim().toLowerCase();
  if (!sha) return false;
  if (!active || active.commitSha?.toLowerCase() !== sha) return true;
  const branch = body.targetBranch?.trim();
  return Boolean(branch) && branch !== active.targetBranch;
}

/**
 * FR-6.1 numbered remediation attempts, written and audited in the caller's tenant transaction.
 *  - Step 1 (report ACCEPTED): creates attempt N+1 as PROPOSED; any earlier open attempt is SUPERSEDED.
 *  - Step 2 (report FIX_PROPOSED): updates the active attempt's evidence, or records its deployment
 *    (environment, version, deployed_at) as DEPLOYED.
 * VERIFIED and FAILED come only from the audited retest closures, SUPERSEDED only from a new attempt or a
 * cancelled proposal; finished attempts are never rewritten.
 */
export async function saveRemediationRecord(
  tx: Prisma.TransactionClient,
  audit: AuditService,
  args: { report: ReportForRemediation; organizationId: string; actorUserId: string | null; body: RemediationWriteInput; proof?: CommitProof | null },
) {
  const { report, organizationId, actorUserId, body, proof } = args;
  const status = body.status ?? RemediationStatus.PROPOSED;
  if (status !== RemediationStatus.PROPOSED && status !== RemediationStatus.DEPLOYED) {
    throw new BadRequestException('Remediation status can only be PROPOSED or DEPLOYED; retests set VERIFIED or FAILED.');
  }
  const { evidenceType, configHash, configArtifactCiphertext } = validateRemediationEvidence(body);
  const isCode = evidenceType === 'CODE_COMMIT';
  const commitSha = isCode ? body.commitSha?.trim() || null : null;
  if (commitSha && !/^[0-9a-f]{7,40}$/i.test(commitSha)) {
    throw new BadRequestException('commitSha must be a 7 to 40 character hexadecimal git commit id.');
  }

  /** FR-6.2: the caller asks GitHub before this transaction; a new commit without that answer is never stored. */
  const proven = (): CommitProof => {
    if (!commitSha) throw new BadRequestException('Name the commit that fixes it, or link a sealed configuration.');
    if (!proof || proof.commitSha !== commitSha.toLowerCase()) throw new UnprocessableEntityException('This commit was not checked with GitHub, so it was not linked. Try again.');
    return proof;
  };

  /** DEC-048: nobody outside can check a configuration, so a new one is only stored together with its proof files. */
  const proofIds = [...new Set(body.proofAttachmentIds ?? [])];
  const needProofFiles = () => {
    if (proofIds.length === 0) throw new BadRequestException('Add at least one file that proves the configuration change.');
    if (proofIds.length > MAX_FIX_PROOFS) throw new BadRequestException(`A fix can carry up to ${MAX_FIX_PROOFS} proof files.`);
  };
  const bindProofFiles = async (remediationRecordId: string): Promise<string[]> => {
    const bound = await tx.attachment.updateMany({
      where: { id: { in: proofIds }, reportId: report.id, area: 'FIX_PROOF', remediationRecordId: null },
      data: { remediationRecordId },
    });
    if (bound.count !== proofIds.length) throw new ConflictException('A proof file is missing or already belongs to another fix. Add it again.');
    // Counted after the attempt's own row was written, which holds back a second request until this one is done.
    const total = await tx.attachment.count({ where: { reportId: report.id, remediationRecordId } });
    if (total > MAX_FIX_PROOFS) throw new BadRequestException(`A fix can carry up to ${MAX_FIX_PROOFS} proof files.`);
    const rows = await tx.attachment.findMany({ where: { id: { in: proofIds } }, select: { ciphertextSha256: true } });
    return rows.map((r) => r.ciphertextSha256).sort();
  };
  if (isCode && proofIds.length > 0) throw new BadRequestException('Proof files belong to a configuration change. A commit is checked with GitHub.');

  let proofSha256: string[] = [];
  let attemptNo: number;
  let action: string;
  let record;
  if (report.state === ReportState.ACCEPTED) {
    if (status !== RemediationStatus.PROPOSED) {
      throw new ConflictException('Propose the fix first; a deployment is recorded once the report is FIX_PROPOSED.');
    }
    attemptNo = report.remediationAttemptNo + 1;
    if (body.attemptNo !== undefined && body.attemptNo !== attemptNo) {
      throw new ConflictException(`The next remediation attempt is #${attemptNo}.`);
    }
    const checked = isCode ? proven() : null;
    if (!isCode) needProofFiles();
    await tx.remediationRecord.updateMany({
      where: { reportId: report.id, status: { in: OPEN_STATUSES } },
      data: { status: RemediationStatus.SUPERSEDED },
    });
    record = await tx.remediationRecord.create({
      data: {
        reportId: report.id,
        attemptNo,
        status: RemediationStatus.PROPOSED,
        evidenceType,
        commitSha: checked?.commitSha ?? null,
        targetBranch: checked?.targetBranch ?? null,
        repoName: checked?.repoName ?? null,
        verifiedBranchHeadSha: checked?.branchHeadSha ?? null,
        githubSignatureVerified: checked?.signatureVerified ?? null,
        configHash,
        configArtifactCiphertext,
        remediationNotesCiphertext: body.remediationNotesCiphertext || null,
      },
    });
    if (!isCode) proofSha256 = await bindProofFiles(record.id);
    await tx.report.update({ where: { id: report.id }, data: { remediationAttemptNo: attemptNo } });
    action = 'REMEDIATION_PROPOSED';
  } else if (report.state === ReportState.FIX_PROPOSED) {
    attemptNo = report.remediationAttemptNo;
    if (body.attemptNo !== undefined && body.attemptNo !== attemptNo) {
      throw new ConflictException(`Only the active remediation attempt #${attemptNo} can be updated.`);
    }
    const active = await tx.remediationRecord.findUnique({ where: { reportId_attemptNo: { reportId: report.id, attemptNo } } });
    if (!active || !OPEN_STATUSES.includes(active.status)) {
      throw new ConflictException('The active remediation attempt is not open for changes.');
    }
    if (active.status === RemediationStatus.DEPLOYED && status === RemediationStatus.PROPOSED) {
      throw new ConflictException('This attempt is already deployed; record the deployment again to change it.');
    }
    const deploying = status === RemediationStatus.DEPLOYED;
    const deploymentEnv = body.deploymentEnv?.trim();
    const deployedVersion = body.deployedVersion?.trim();
    if (deploying) {
      if (!deploymentEnv || !(DEPLOYMENT_ENVIRONMENTS as readonly string[]).includes(deploymentEnv)) {
        throw new BadRequestException(`deploymentEnv must be one of ${DEPLOYMENT_ENVIRONMENTS.join(', ')} (FR-6.1b).`);
      }
      if (!deployedVersion) {
        throw new BadRequestException('deployedVersion is required to record a deployment (FR-6.1b).');
      }
    }
    // Omitting evidenceType keeps the attempt's existing evidence (e.g. recording the deployment of a config
    // snapshot); naming it replaces the evidence, validated as above.
    const keepsConfig = body.evidenceType === undefined && active.evidenceType !== 'CODE_COMMIT' && !commitSha;
    const checked = isCode && !keepsConfig && (active.evidenceType !== 'CODE_COMMIT' || needsCommitProof(body, active)) ? proven() : null;
    // Restating the configuration the attempt already holds needs no new proof; any other one does.
    const newConfig = !isCode && configHash !== active.configHash;
    if (newConfig) needProofFiles();
    const evidence = keepsConfig
        ? {
            evidenceType: active.evidenceType,
            commitSha: null,
            targetBranch: null,
            configHash: active.configHash,
            configArtifactCiphertext: active.configArtifactCiphertext,
          }
        : {
            evidenceType,
            commitSha: isCode ? (checked?.commitSha ?? active.commitSha) : null,
            targetBranch: isCode ? (checked?.targetBranch ?? active.targetBranch) : null,
            ...(checked ? { repoName: checked.repoName, verifiedBranchHeadSha: checked.branchHeadSha, githubSignatureVerified: checked.signatureVerified } : isCode ? {} : { repoName: null, verifiedBranchHeadSha: null, githubSignatureVerified: null }),
            configHash: isCode ? null : configHash,
            configArtifactCiphertext: isCode ? null : configArtifactCiphertext,
          };
    record = await tx.remediationRecord.update({
      where: { id: active.id },
      data: {
        status,
        ...evidence,
        remediationNotesCiphertext: body.remediationNotesCiphertext || active.remediationNotesCiphertext,
        ...(deploying ? { deploymentEnv, deployedVersion, deployedAt: new Date() } : {}),
      },
    });
    // Proof belongs to one configuration. When a commit or another configuration takes its place, the old files stay with
    // the report as team files, but no longer count as proof of this attempt.
    const replaced = active.evidenceType !== 'CODE_COMMIT' && !keepsConfig && (isCode || newConfig);
    if (replaced) await tx.attachment.updateMany({ where: { reportId: report.id, remediationRecordId: active.id }, data: { remediationRecordId: null } });
    if (!isCode && proofIds.length > 0) proofSha256 = await bindProofFiles(record.id);
    action = deploying ? 'REMEDIATION_DEPLOYED' : 'REMEDIATION_UPDATED';
  } else {
    throw new ConflictException('Remediation can only be recorded while a report is ACCEPTED or FIX_PROPOSED (FR-6.1).');
  }

  await audit.appendEvent(
    {
      organizationId,
      organizationSlug: report.organization.slug,
      reportId: report.id,
      actorType: ActorType.DEFENDER,
      actorUserId,
      action,
      targetEntityType: 'REMEDIATION_RECORD',
      targetEntityId: record.id,
      remediationRecordId: record.id,
      remediationAttemptNo: record.attemptNo,
      deploymentEnv: record.deploymentEnv,
      deployedVersion: record.deployedVersion,
      evidence: remediationEvidence(record),
      evidencePayloadSha256: createHash('sha256')
        .update(JSON.stringify({ evidenceType: record.evidenceType, commitSha: record.commitSha, configHash: record.configHash, ...(proofSha256.length ? { proofSha256 } : {}) }))
        .digest('hex'),
    },
    tx,
  );
  return record;
}
