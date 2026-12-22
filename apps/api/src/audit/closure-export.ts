import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { MembershipRole, Prisma, ReportState } from '@prisma/client';
import type { CheckpointReceiptPayload } from './checkpoint-signer.js';
import { computeSaltedCommitment } from './jcs.util.js';

export const REDACTED = '[REDACTED]';

const TERMINAL = new Set<ReportState>([
  ReportState.VERIFIED_RESEARCHER,
  ReportState.VERIFIED_INTERNAL,
  ReportState.CLOSED_UNVERIFIED_TIMEOUT,
  ReportState.CLOSED_INCOMPLETE,
  ReportState.RISK_ACCEPTED,
  ReportState.REJECTED_INVALID,
  ReportState.REJECTED_SPAM,
  ReportState.DUPLICATE,
  ReportState.WITHDRAWN,
]);

export interface ClosureExportOptions {
  redactAsset: boolean;
  redactCommit: boolean;
}

interface Salts {
  asset_salt_hex: string;
  evidence_salt_hex: string;
}

type ChainEvent = Record<string, unknown> & { report_seq_no: number; from_state: string | null; to_state: string | null; report_chain_hash: string };

/**
 * FR-7.7a: builds the export_payload of a bbt-closure-export-v1 document inside the caller's tenant transaction.
 * It holds Class A metadata and hashes only: never report text, organization ids or account ids.
 * It refuses, with the reason, whenever the offline verifier would not accept the result.
 */
export async function buildClosurePayload(
  tx: Prisma.TransactionClient,
  organizationId: string,
  reportId: string,
  caller: { userId: string; role?: string },
  options: ClosureExportOptions,
) {
  const report = await tx.report.findFirst({
    where: { id: reportId, organizationId },
    select: {
      id: true,
      state: true,
      operationalLabel: true,
      assetScope: true,
      program: { select: { slug: true } },
      organization: { select: { slug: true } },
      recipients: { where: { userId: caller.userId }, select: { id: true }, take: 1 },
      remediations: true,
    },
  });
  if (!report) throw new NotFoundException('That report does not exist.');
  if (caller.role !== MembershipRole.ORG_OWNER && report.recipients.length === 0) {
    throw new ForbiddenException('Only a recipient of this report or the organization owner can export its certificate.');
  }
  if (!TERMINAL.has(report.state)) throw new ConflictException('The certificate is available once the report is closed.');

  const events = await tx.auditEvent.findMany({ where: { organizationId, reportId }, orderBy: { reportSeqNo: 'asc' } });
  if (events.length === 0 || events.some((e) => !e.reportChainInputsJson || !e.reportChainHash)) {
    throw new ConflictException('Part of this report\'s history was recorded before certificates existed, so it cannot be proven offline.');
  }
  const chain = events.map((e) => ({ ...(e.reportChainInputsJson as object), report_chain_hash: e.reportChainHash }) as ChainEvent);

  const closureIndex = chain.findLastIndex((e) => e.from_state !== e.to_state && e.to_state === report.state);
  const afterClosure = chain.slice(closureIndex + 1);
  if (closureIndex < 0 || afterClosure.some((e) => e.from_state !== report.state || e.to_state !== report.state)) {
    throw new ConflictException('The recorded history does not match the report\'s current state, so no certificate can be issued.');
  }
  const closure = chain[closureIndex];
  const salts = events[closureIndex].commitmentSaltsJson as unknown as Salts;

  const fix = report.remediations.find((r) => r.id === closure.remediation_record_id) ?? null;
  const evidence = {
    evidence_type: fix?.evidenceType ?? null,
    commit_sha: fix?.commitSha ?? null,
    branch_name: fix?.targetBranch ?? null,
    config_hash: fix?.configHash ?? null,
  };
  if (
    computeSaltedCommitment('asset_scope', salts.asset_salt_hex, report.assetScope) !== closure.asset_scope_commitment ||
    computeSaltedCommitment('evidence', salts.evidence_salt_hex, evidence) !== closure.evidence_commitment
  ) {
    throw new ConflictException('The fix details changed after the report was closed, so the certificate would not verify.');
  }

  const last = events[events.length - 1];
  const receipt: CheckpointReceiptPayload = {
    checkpoint_key_id: last.checkpointKeyId!,
    organization_slug: report.organization.slug,
    org_commitment: last.orgCommitment,
    tenant_seq_no: last.tenantSeqNo.toString(10),
    event_digest: last.eventDigest,
    tenant_row_hash: last.tenantRowHash,
    report_id: last.reportId,
    report_seq_no: last.reportSeqNo!.toString(10),
    report_chain_hash: last.reportChainHash,
    timestamp_iso8601: last.timestamp.toISOString(),
  };

  return {
    summary: {
      report_id: report.id,
      organization_slug: report.organization.slug,
      program_slug: report.program.slug,
      operational_label: closure.operational_label,
      cvss_vector: closure.cvss_vector,
      cvss_score: closure.cvss_score,
      remediation_attempt_no: closure.remediation_attempt_no,
      evidence_type: evidence.evidence_type,
      config_hash: evidence.config_hash,
      deployment_env: closure.deployment_env,
      deployed_version: closure.deployed_version,
      deployed_at: fix?.deployedAt?.toISOString() ?? null,
      terminal_state: report.state,
      closure_report_seq_no: closure.report_seq_no,
      submitted_at: chain[0].timestamp_iso8601,
      closed_at: closure.timestamp_iso8601,
      asset_scope: options.redactAsset ? REDACTED : report.assetScope,
      commit_sha: options.redactCommit && evidence.commit_sha ? REDACTED : evidence.commit_sha,
      branch_name: options.redactCommit && evidence.branch_name ? REDACTED : evidence.branch_name,
    },
    report_chain: chain,
    unredacted_salts: {
      ...(options.redactAsset ? {} : { asset_salt_hex: salts.asset_salt_hex }),
      ...(options.redactCommit && evidence.commit_sha ? {} : { evidence_salt_hex: salts.evidence_salt_hex }),
    },
    terminal_checkpoint_receipt: { ...receipt, signature_hex: last.checkpointSignature },
  };
}
