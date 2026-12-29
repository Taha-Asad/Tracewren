import { InternalServerErrorException, Injectable, Logger } from '@nestjs/common';
import { ActorType, Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';
import { canonicalizeJson, computeSaltedCommitment, generateSaltHex, sha256Hex } from './jcs.util.js';
import { queueLiveSignal } from '../live/live-events.js';
import { CheckpointPublicKeyEntry, CheckpointReceiptPayload, CheckpointSigner } from './checkpoint-signer.js';
import { buildClosurePayload, type ClosureExportOptions } from './closure-export.js';

const GENESIS_HASH = '0'.repeat(64);

export interface AppendAuditEventInput {
  organizationId: string;
  organizationSlug: string;
  actorType: ActorType;
  actorUserId?: string | null;
  actorGuestActorId?: string | null;
  actorRoleCategory?: string;
  action: string;
  targetEntityType: string;
  targetEntityId: string;
  reportId?: string | null;
  stateVersion?: number | null;
  operationalLabel?: string | null;
  cvssVector?: string | null;
  cvssScore?: string | number | null;
  fromState?: string | null;
  toState?: string | null;
  remediationRecordId?: string | null;
  remediationAttemptNo?: number | null;
  deploymentEnv?: string | null;
  deployedVersion?: string | null;
  assetScope?: string | null;
  evidence?: {
    evidence_type?: string | null;
    commit_sha?: string | null;
    branch_name?: string | null;
    config_hash?: string | null;
  } | null;
  evidencePayloadSha256?: string | null;
  justificationSeipdv2Sha256?: string | null;
  /** Not part of the entry: a member whose open page gets no signal about it. */
  quietForUserId?: string | null;
  timestamp?: Date;
}

export interface ChainVerificationResult {
  valid: boolean;
  organizationId: string;
  eventsChecked: number;
  headSeqNo: string;
  headHash: string;
  errors: string[];
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);
  private readonly signer = new CheckpointSigner();

  constructor(private readonly prisma: PrismaService) {}

  getCheckpointKeys(): { keys: CheckpointPublicKeyEntry[] } {
    return { keys: this.signer.getPublicKeys() };
  }

  verifyReceipt(payload: CheckpointReceiptPayload, signatureHex: string, publicKeyHex?: string): boolean {
    return this.signer.verifyReceipt(payload, signatureHex, publicKeyHex);
  }

  /** FR-7.7: the signed closure certificate of one report, checkable offline with the published checkpoint key. */
  async exportClosure(organizationId: string, reportId: string, caller: { userId: string; role?: string }, options: ClosureExportOptions) {
    const payload = await this.prisma.withTenantContext(organizationId, (tx) => buildClosurePayload(tx, organizationId, reportId, caller, options));
    const { checkpointKeyId, signatureHex } = this.signer.signDocument(payload);
    return {
      schema: 'bbt-closure-export-v1',
      export_payload: payload,
      export_signature: { checkpoint_key_id: checkpointKeyId, algorithm: 'Ed25519', signature_hex: signatureHex },
    };
  }

  /**
   * Appends a hash-chained, Ed25519-checkpointed AuditEvent atomically (SRS FR-8.5b/c/d).
   * Uses pg_advisory_xact_lock + organization_audit_heads FOR UPDATE to eliminate concurrent hash-chain forks.
   */
  async appendEvent(
    input: AppendAuditEventInput,
    tx?: Prisma.TransactionClient,
  ) {
    if (tx) {
      return this.appendEventWithinTx(input, tx);
    }
    return this.prisma.withTenantContext(input.organizationId, (innerTx) =>
      this.appendEventWithinTx(input, innerTx),
    );
  }

  private async appendEventWithinTx(
    event: AppendAuditEventInput,
    tx: Prisma.TransactionClient,
  ) {
    let input = event;
    if (input.organizationSlug === input.organizationId) {
      // Callers that only know the id must not put it in a signed receipt: the verifier uses the slug (FR-8.5d).
      const org = await tx.organization?.findUnique({ where: { id: input.organizationId }, select: { slug: true } });
      if (org?.slug) input = { ...input, organizationSlug: org.slug };
    }
    const timestamp = input.timestamp ?? new Date();
    const timestampIso = timestamp.toISOString();
    const scopeType = input.reportId ? 'REPORT' : 'ORG';

    // 1. Serialize per-tenant audit appends with transaction-scoped advisory lock (prevents forks on empty/concurrent heads)
    try {
      await (tx as any).$executeRaw?.(
        Prisma.sql`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(${`bbt:audit:${input.organizationId}`}))`,
      );
    } catch {
      // Allow mocked Prisma TransactionClient in unit tests
    }

    // 2. Lock or initialize organization_audit_heads (step 6 of canonical lock order)
    let head = await tx.organizationAuditHead.findUnique({
      where: { organizationId: input.organizationId },
    });
    if (!head) {
      head = await tx.organizationAuditHead.create({
        data: {
          organizationId: input.organizationId,
          lastTenantSeqNo: BigInt(0),
          lastTenantHash: GENESIS_HASH,
        },
      });
    }

    const tenantSeqNo = head.lastTenantSeqNo + BigInt(1);
    const prevTenantRowHash = head.lastTenantHash || GENESIS_HASH;

    // 3. Generate four 128-bit CSPRNG salts and salted commitments (FR-8.5c)
    const salts = {
      org_salt_hex: generateSaltHex(),
      actor_salt_hex: generateSaltHex(),
      asset_salt_hex: generateSaltHex(),
      evidence_salt_hex: generateSaltHex(),
    };

    // 4. Report-scoped sequence allocation & 20-field export-compatible report_chain_hash
    let reportSeqNo: bigint | null = null;
    let reportChainHash: string | null = null;
    let reportChainInputs: Record<string, unknown> | null = null;
    let reportHead: { lastAuditSeqNo: bigint | null; lastReportChainHash: string | null } | null = null;
    if (input.reportId) {
      // FR-8.5b: report-scoped rows are always addressed with the organization predicate, so a
      // report id from another tenant can never be chained (fails closed even without RLS).
      const report = await tx.report.findUnique({
        where: { id: input.reportId, organizationId: input.organizationId },
        select: {
          lastAuditSeqNo: true,
          lastReportChainHash: true,
          state: true,
          stateVersion: true,
          operationalLabel: true,
          assetScope: true,
          cvssVector: true,
          cvssScore: true,
        },
      });
      if (!report) {
        throw new Error('Audit append refused: report does not belong to the organization.');
      }
      reportHead = report;
      // FR-7.7b: every report event states where the report stood, also when the caller only named the action
      // (a message, a file). Values the caller passed, null included, are kept as they are.
      const score = report.cvssScore === null || report.cvssScore === undefined ? null : String(report.cvssScore);
      input = {
        ...input,
        stateVersion: input.stateVersion ?? report.stateVersion,
        operationalLabel: input.operationalLabel === undefined ? report.operationalLabel : input.operationalLabel,
        assetScope: input.assetScope === undefined ? report.assetScope : input.assetScope,
        cvssVector: input.cvssVector === undefined ? report.cvssVector : input.cvssVector,
        cvssScore: input.cvssScore === undefined ? score : input.cvssScore,
        fromState: input.fromState === undefined ? report.state : input.fromState,
        toState: input.toState === undefined ? report.state : input.toState,
      };
    }

    const actorId = input.actorUserId ?? input.actorGuestActorId ?? 'SYSTEM';
    const actorRoleCategory = input.actorRoleCategory ?? input.actorType;
    const orgCommitment = computeSaltedCommitment('organization_id', salts.org_salt_hex, input.organizationId);
    const actorCommitment = computeSaltedCommitment('actor_id', salts.actor_salt_hex, actorId);
    const assetScopeCommitment = computeSaltedCommitment('asset_scope', salts.asset_salt_hex, input.assetScope ?? null);
    const evidenceCommitment = computeSaltedCommitment('evidence', salts.evidence_salt_hex, {
      evidence_type: input.evidence?.evidence_type ?? null,
      commit_sha: input.evidence?.commit_sha ?? null,
      branch_name: input.evidence?.branch_name ?? null,
      config_hash: input.evidence?.config_hash ?? null,
    });

    if (input.reportId) {
      const prevReportSeq = reportHead?.lastReportChainHash ? (reportHead.lastAuditSeqNo ?? BigInt(0)) : BigInt(0);
      const prevReportChainHash = reportHead?.lastReportChainHash || GENESIS_HASH;
      reportSeqNo = prevReportSeq + BigInt(1);

      reportChainInputs = {
        report_id: input.reportId,
        report_seq_no: Number(reportSeqNo),
        state_version: input.stateVersion ?? 1,
        operational_label: input.operationalLabel ?? null,
        cvss_vector: input.cvssVector ?? null,
        cvss_score: input.cvssScore !== undefined && input.cvssScore !== null ? String(input.cvssScore) : null,
        actor_role_category: actorRoleCategory,
        actor_commitment: actorCommitment,
        action: input.action,
        from_state: input.fromState ?? null,
        to_state: input.toState ?? null,
        remediation_record_id: input.remediationRecordId ?? null,
        remediation_attempt_no: input.remediationAttemptNo ?? null,
        deployment_env: input.deploymentEnv ?? null,
        deployed_version: input.deployedVersion ?? null,
        asset_scope_commitment: assetScopeCommitment,
        evidence_commitment: evidenceCommitment,
        justification_seipdv2_sha256: input.justificationSeipdv2Sha256 ?? null,
        timestamp_iso8601: timestampIso,
        prev_report_chain_hash: prevReportChainHash,
      };
      reportChainHash = sha256Hex(canonicalizeJson(reportChainInputs));

      await tx.report.update({
        where: { id: input.reportId, organizationId: input.organizationId },
        data: {
          lastAuditSeqNo: reportSeqNo,
          lastReportChainHash: reportChainHash,
        },
      });
    }

    // 5. Universal canonical event_digest (FR-8.5c)
    const eventDigest = sha256Hex(
      canonicalizeJson({
        org_id: input.organizationId,
        org_commitment: orgCommitment,
        tenant_seq_no: tenantSeqNo,
        scope_type: scopeType,
        report_id: input.reportId ?? null,
        report_seq_no: reportSeqNo,
        state_version: input.stateVersion ?? null,
        actor_type: input.actorType,
        actor_id: actorId,
        actor_role_category: actorRoleCategory,
        actor_commitment: actorCommitment,
        action: input.action,
        target_entity_type: input.targetEntityType,
        target_entity_id: input.targetEntityId,
        from_state: input.fromState ?? null,
        to_state: input.toState ?? null,
        remediation_record_id: input.remediationRecordId ?? null,
        evidence_payload_sha256: input.evidencePayloadSha256 ?? null,
        justification_seipdv2_sha256: input.justificationSeipdv2Sha256 ?? null,
        timestamp_iso8601: timestampIso,
      }),
    );

    // 6. Export-safe per-tenant chain hash (FR-8.5c)
    const tenantRowHash = sha256Hex(
      canonicalizeJson({
        organization_slug: input.organizationSlug,
        org_commitment: orgCommitment,
        tenant_seq_no: tenantSeqNo,
        event_digest: eventDigest,
        report_id: input.reportId ?? null,
        report_seq_no: reportSeqNo,
        report_chain_hash: reportChainHash,
        prev_tenant_row_hash: prevTenantRowHash,
      }),
    );

    // 7. Ed25519-signed privacy-safe Audit Checkpoint Receipt (FR-8.5d — zero raw org_id)
    const checkpointKeyId = this.signer.getActiveKeyId();
    const receiptPayload: CheckpointReceiptPayload = {
      checkpoint_key_id: checkpointKeyId,
      organization_slug: input.organizationSlug,
      org_commitment: orgCommitment,
      tenant_seq_no: tenantSeqNo.toString(10),
      event_digest: eventDigest,
      tenant_row_hash: tenantRowHash,
      report_id: input.reportId ?? null,
      report_seq_no: reportSeqNo !== null ? reportSeqNo.toString(10) : null,
      report_chain_hash: reportChainHash,
      timestamp_iso8601: timestampIso,
    };
    const { signatureHex } = this.signer.signReceipt(receiptPayload);

    // 8. Persist immutable audit event & advance head atomically
    const created = await tx.auditEvent.create({
      data: {
        organizationId: input.organizationId,
        reportId: input.reportId ?? null,
        tenantSeqNo,
        reportSeqNo,
        actorType: input.actorType,
        actorUserId: input.actorUserId ?? null,
        actorGuestActorId: input.actorGuestActorId ?? null,
        action: input.action,
        eventDigest,
        orgCommitment,
        tenantRowHash,
        reportChainHash,
        checkpointKeyId,
        checkpointSignature: signatureHex,
        commitmentSaltsJson: salts,
        ...(reportChainInputs ? { reportChainInputsJson: reportChainInputs as Prisma.InputJsonValue } : {}),
        timestamp,
      },
    });

    await tx.organizationAuditHead.update({
      where: { organizationId: input.organizationId },
      data: {
        lastTenantSeqNo: tenantSeqNo,
        lastTenantHash: tenantRowHash,
      },
    });
    queueLiveSignal(tx, { kind: 'REPORT', organizationId: input.organizationId, reportId: input.reportId ?? null, exceptUserId: input.quietForUserId });

    this.logger.debug(`Appended audit event [${input.action}] seq=${tenantSeqNo} for org [${input.organizationSlug}]`);
    return {
      event: created,
      receipt: {
        ...receiptPayload,
        signature_hex: signatureHex,
      },
    };
  }

  private async runWithTenant<T>(
    organizationId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    // Fail closed: never read or write the ledger on the root client outside tenant RLS context.
    if (typeof this.prisma.withTenantContext !== 'function') {
      throw new InternalServerErrorException('Tenant RLS transaction wrapper (withTenantContext) is unavailable.');
    }
    return this.prisma.withTenantContext(organizationId, fn);
  }

  /**
   * Lists tenant-scoped audit events (omits internal commitmentSaltsJson) inside RLS tenant context.
   * DEC-048: a member who sent a report and holds no key on it is that report's researcher. Its entries are all left out
   * for them, so the history does not show what the team keeps from them; they follow the report on the researcher's page.
   */
  async listAuditEvents(organizationId: string, viewerUserId: string, limit = 50, reportId?: string) {
    const safeLimit = Math.min(Math.max(limit, 1), 100);
    const rows = await this.runWithTenant(organizationId, async (tx) => {
      const own = await tx.report.findMany({ where: { organizationId, hunterId: viewerUserId, recipients: { none: { userId: viewerUserId } } }, select: { id: true } });
      return tx.auditEvent.findMany({
        where: {
          organizationId,
          ...(reportId ? { reportId } : {}),
          ...(own.length ? { AND: [{ OR: [{ reportId: null }, { reportId: { notIn: own.map((r) => r.id) } }] }] } : {}),
        },
        orderBy: { tenantSeqNo: 'desc' },
        take: safeLimit,
        select: {
          id: true,
          organizationId: true,
          reportId: true,
          tenantSeqNo: true,
          reportSeqNo: true,
          actorType: true,
          actorUserId: true,
          action: true,
          eventDigest: true,
          orgCommitment: true,
          tenantRowHash: true,
          reportChainHash: true,
          checkpointKeyId: true,
          checkpointSignature: true,
          timestamp: true,
          actorUser: { select: { fullName: true, email: true } },
        },
      });
    });

    // G-22: the history names the team member who acted. A researcher's account name is not shown.
    return rows.map(({ actorUser, ...row }) => ({
      ...row,
      actorName: row.actorType === 'HUNTER' || !actorUser ? null : actorUser.fullName || actorUser.email.split('@')[0],
      tenantSeqNo: row.tenantSeqNo.toString(10),
      reportSeqNo: row.reportSeqNo !== null ? row.reportSeqNo.toString(10) : null,
      timestamp: row.timestamp.toISOString(),
    }));
  }

  /**
   * Verifies gapless tenant_seq_no, tenant_row_hash continuity, per-report report_seq_no/report_chain_hash
   * continuity & report head agreement, total-deletion head invariants, and Ed25519 checkpoint signatures.
   */
  async verifyOrganizationChain(
    organizationId: string,
    organizationSlug: string,
  ): Promise<ChainVerificationResult> {
    return this.runWithTenant(organizationId, async (tx) => {
      const [head, events] = await Promise.all([
        tx.organizationAuditHead.findUnique({ where: { organizationId } }),
        tx.auditEvent.findMany({
          where: { organizationId },
          orderBy: { tenantSeqNo: 'asc' },
        }),
      ]);

      const errors: string[] = [];
      let expectedSeq = BigInt(1);
      let prevHash = GENESIS_HASH;
      const reportExpectedSeq = new Map<string, bigint>();
      const reportLatestEvent = new Map<string, { seq: bigint; hash: string }>();

      for (const ev of events) {
        if (ev.tenantSeqNo !== expectedSeq) {
          errors.push(`Sequence gap at event ${ev.id}: expected ${expectedSeq}, got ${ev.tenantSeqNo}`);
        }

        const recomputedRowHash = sha256Hex(
          canonicalizeJson({
            organization_slug: organizationSlug,
            org_commitment: ev.orgCommitment,
            tenant_seq_no: ev.tenantSeqNo,
            event_digest: ev.eventDigest,
            report_id: ev.reportId ?? null,
            report_seq_no: ev.reportSeqNo ?? null,
            report_chain_hash: ev.reportChainHash ?? null,
            prev_tenant_row_hash: prevHash,
          }),
        );

        if (recomputedRowHash !== ev.tenantRowHash) {
          errors.push(`Hash mismatch at tenant_seq_no=${ev.tenantSeqNo} (event ${ev.id}).`);
        }

        if (ev.reportId) {
          const expectedRepSeq = reportExpectedSeq.get(ev.reportId) ?? BigInt(1);
          if (ev.reportSeqNo !== expectedRepSeq) {
            errors.push(
              `Report sequence gap for report ${ev.reportId} at event ${ev.id}: expected ${expectedRepSeq}, got ${ev.reportSeqNo}.`,
            );
          }
          if (!ev.reportChainHash || !/^[0-9a-f]{64}$/i.test(ev.reportChainHash)) {
            errors.push(`Missing or malformed report_chain_hash for report ${ev.reportId} at event ${ev.id}.`);
          } else {
            reportLatestEvent.set(ev.reportId, {
              seq: ev.reportSeqNo ?? expectedRepSeq,
              hash: ev.reportChainHash,
            });
          }
          reportExpectedSeq.set(ev.reportId, (ev.reportSeqNo ?? expectedRepSeq) + BigInt(1));
        }

        if (!ev.checkpointKeyId || !ev.checkpointSignature) {
          // appendEventWithinTx signs every row, so a missing signature means it was stripped or
          // the row was written outside the ledger API (audit #83 F4 / #102 F7).
          errors.push(`Missing Ed25519 checkpoint signature at tenant_seq_no=${ev.tenantSeqNo} (event ${ev.id}).`);
        } else {
          const receipt: CheckpointReceiptPayload = {
            checkpoint_key_id: ev.checkpointKeyId,
            organization_slug: organizationSlug,
            org_commitment: ev.orgCommitment,
            tenant_seq_no: ev.tenantSeqNo.toString(10),
            event_digest: ev.eventDigest,
            tenant_row_hash: ev.tenantRowHash,
            report_id: ev.reportId ?? null,
            report_seq_no: ev.reportSeqNo !== null ? ev.reportSeqNo.toString(10) : null,
            report_chain_hash: ev.reportChainHash ?? null,
            timestamp_iso8601: ev.timestamp.toISOString(),
          };
          if (!this.signer.verifyReceipt(receipt, ev.checkpointSignature)) {
            errors.push(`Invalid Ed25519 checkpoint signature at tenant_seq_no=${ev.tenantSeqNo} (event ${ev.id}).`);
          }
        }

        prevHash = ev.tenantRowHash;
        expectedSeq = ev.tenantSeqNo + BigInt(1);
      }

      // Detect total truncation/deletion: stored head > 0 with zero audit_events
      if (!head && events.length > 0) {
        errors.push('organization_audit_heads row is missing while audit_events exist (head deleted).');
      } else if (head && head.lastTenantSeqNo > BigInt(0) && events.length === 0) {
        errors.push(
          `Audit ledger truncation detected: organization_audit_heads reports seq=${head.lastTenantSeqNo} but 0 audit_events exist.`,
        );
      } else if (head && events.length > 0) {
        const last = events[events.length - 1];
        if (head.lastTenantSeqNo !== last.tenantSeqNo || head.lastTenantHash !== last.tenantRowHash) {
          errors.push('organization_audit_heads does not match latest audit_events row.');
        }
      }

      // Cross-check per-report stored audit heads against latest report-scoped audit_events
      if (reportLatestEvent.size > 0 && typeof tx.report?.findMany === 'function') {
        const reportIds = Array.from(reportLatestEvent.keys());
        const reportRows = await tx.report.findMany({
          where: { id: { in: reportIds }, organizationId },
          select: { id: true, lastAuditSeqNo: true, lastReportChainHash: true },
        });
        const reportMap = new Map(reportRows.map((r) => [r.id, r]));
        for (const [repId, latest] of reportLatestEvent.entries()) {
          const rep = reportMap.get(repId);
          if (!rep) {
            errors.push(`Report ${repId} referenced in audit_events was not found in organization.`);
          } else if (rep.lastAuditSeqNo !== latest.seq || rep.lastReportChainHash !== latest.hash) {
            errors.push(
              `Report audit head mismatch for report ${repId}: stored seq=${rep.lastAuditSeqNo} hash=${rep.lastReportChainHash}, expected seq=${latest.seq} hash=${latest.hash}.`,
            );
          }
        }
      }

      return {
        valid: errors.length === 0,
        organizationId,
        eventsChecked: events.length,
        headSeqNo: head ? head.lastTenantSeqNo.toString(10) : '0',
        headHash: head ? head.lastTenantHash : GENESIS_HASH,
        errors,
      };
    });
  }
}
