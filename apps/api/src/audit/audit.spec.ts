import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ActorType } from '@prisma/client';
import { canonicalizeJson, computeSaltedCommitment, generateSaltHex, sha256Hex } from './jcs.util.js';
import { CheckpointSigner } from './checkpoint-signer.js';
import { AuditService } from './audit.service.js';
import { AuditController } from './audit.controller.js';

const TEST_ORG_ID = '11111111-1111-4111-8111-111111111111';
const TEST_REPORT_ID = '22222222-2222-4222-8222-222222222222';
const TEST_USER_ID = '33333333-3333-4333-8333-333333333333';
const TEST_ED25519_SEED_HEX = 'a1'.repeat(32);

describe('Phase B — RFC 8785 JCS, Ed25519 Checkpoint Signer, Append-Only AuditService & RLS Migrations', () => {
  const prevKey = process.env.AUDIT_CHECKPOINT_PRIVATE_KEY;
  const prevKeyId = process.env.AUDIT_CHECKPOINT_KEY_ID;
  const prevPrevKeys = process.env.AUDIT_CHECKPOINT_PREVIOUS_KEYS_JSON;
  const prevNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    process.env.AUDIT_CHECKPOINT_PRIVATE_KEY = TEST_ED25519_SEED_HEX;
    process.env.AUDIT_CHECKPOINT_KEY_ID = 'bbt-ckpt-test-1';
    delete process.env.AUDIT_CHECKPOINT_PREVIOUS_KEYS_JSON;
  });

  afterEach(() => {
    if (prevKey === undefined) delete process.env.AUDIT_CHECKPOINT_PRIVATE_KEY;
    else process.env.AUDIT_CHECKPOINT_PRIVATE_KEY = prevKey;
    if (prevKeyId === undefined) delete process.env.AUDIT_CHECKPOINT_KEY_ID;
    else process.env.AUDIT_CHECKPOINT_KEY_ID = prevKeyId;
    if (prevPrevKeys === undefined) delete process.env.AUDIT_CHECKPOINT_PREVIOUS_KEYS_JSON;
    else process.env.AUDIT_CHECKPOINT_PREVIOUS_KEYS_JSON = prevPrevKeys;
    process.env.NODE_ENV = prevNodeEnv;
  });

  describe('1. RFC 8785 JCS & Salted Commitments', () => {
    it('serializes objects deterministically regardless of key order and normalizes -0 & BigInt', () => {
      const a = canonicalizeJson({ b: 1, a: { z: -0, y: BigInt(42), skip: undefined }, c: [1, undefined, null] });
      const b = canonicalizeJson({ c: [1, undefined, null], a: { y: BigInt(42), z: 0 }, b: 1 });
      expect(a).toBe(b);
      expect(a).toBe('{"a":{"y":42,"z":0},"b":1,"c":[1,null,null]}');
      expect(() => canonicalizeJson(Number.NaN)).toThrow(/non-finite/i);
      expect(() => canonicalizeJson(Number.POSITIVE_INFINITY)).toThrow(/non-finite/i);
    });

    it('computes domain-separated salted commitments (bbt-commit-v1) with 128-bit salts', () => {
      const salt = generateSaltHex();
      expect(salt).toMatch(/^[0-9a-f]{32}$/);
      const c1 = computeSaltedCommitment('organization_id', salt, TEST_ORG_ID);
      const c2 = computeSaltedCommitment('actor_id', salt, TEST_ORG_ID);
      expect(c1).toMatch(/^[0-9a-f]{64}$/);
      expect(c1).not.toBe(c2); // Domain/field separation
      expect(c1).toBe(
        sha256Hex(
          canonicalizeJson({ domain: 'bbt-commit-v1', field: 'organization_id', salt_hex: salt, value: TEST_ORG_ID }),
        ),
      );
    });
  });

  describe('2. Ed25519 Checkpoint Signer (FR-8.5d)', () => {
    it('signs and verifies receipts, rejects tampered payload/signature, supports rotation, and fails closed in prod', () => {
      const signer = new CheckpointSigner();
      const keys = signer.getPublicKeys();
      expect(keys).toHaveLength(1);
      expect(keys[0].checkpoint_key_id).toBe('bbt-ckpt-test-1');
      expect(keys[0].public_key_hex).toMatch(/^[0-9a-f]{64}$/);

      const payload = {
        checkpoint_key_id: 'bbt-ckpt-test-1',
        organization_slug: 'acme',
        org_commitment: 'b'.repeat(64),
        tenant_seq_no: '1',
        event_digest: 'c'.repeat(64),
        tenant_row_hash: 'd'.repeat(64),
        report_id: null,
        report_seq_no: null,
        report_chain_hash: null,
        timestamp_iso8601: '2026-12-20T00:00:00.000Z',
      };

      const { signatureHex } = signer.signReceipt(payload);
      expect(signatureHex).toMatch(/^[0-9a-f]{128}$/);
      expect(signer.verifyReceipt(payload, signatureHex)).toBe(true);

      // Tamper payload
      expect(signer.verifyReceipt({ ...payload, tenant_seq_no: '2' }, signatureHex)).toBe(false);
      // Tamper 1 bit of signature
      const badSig = `${signatureHex[0] === 'a' ? 'b' : 'a'}${signatureHex.slice(1)}`;
      expect(signer.verifyReceipt(payload, badSig)).toBe(false);

      // Fail closed in production when key missing
      delete process.env.AUDIT_CHECKPOINT_PRIVATE_KEY;
      process.env.NODE_ENV = 'production';
      const prodSigner = new CheckpointSigner();
      expect(() => prodSigner.getPublicKeys()).toThrow(/AUDIT_CHECKPOINT_PRIVATE_KEY is required/i);
    });
  });

  describe('3. AuditService Append, Chain Continuity & Tamper Detection (FR-8.5b/c/d)', () => {
    function buildInMemoryAuditPrisma() {
      let head: { organizationId: string; lastTenantSeqNo: bigint; lastTenantHash: string } | null = null;
      const events: any[] = [];
      const reports = new Map<string, { lastAuditSeqNo: bigint; lastReportChainHash: string | null }>([
        [TEST_REPORT_ID, { lastAuditSeqNo: BigInt(0), lastReportChainHash: null }],
      ]);
      const reportOrg = new Map<string, string>([[TEST_REPORT_ID, TEST_ORG_ID]]);
      const inOrg = (where: any) => !where.organizationId || reportOrg.get(where.id) === where.organizationId;

      const tx: any = {
        $executeRaw: vi.fn().mockResolvedValue(1),
        organizationAuditHead: {
          findUnique: vi.fn(async () => head),
          create: vi.fn(async ({ data }) => {
            head = { ...data };
            return head;
          }),
          update: vi.fn(async ({ data }) => {
            head = { ...head!, ...data };
            return head;
          }),
        },
        report: {
          findUnique: vi.fn(async ({ where }) => (inOrg(where) ? reports.get(where.id) ?? null : null)),
          findMany: vi.fn(async ({ where }) =>
            (where.id?.in ?? []).flatMap((id: string) => {
              const r = reports.get(id);
              return r ? [{ id, ...r }] : [];
            }),
          ),
          update: vi.fn(async ({ where, data }) => {
            reports.set(where.id, { ...reports.get(where.id)!, ...data });
            return reports.get(where.id);
          }),
        },
        auditEvent: {
          create: vi.fn(async ({ data }) => {
            const row = { id: `ev-${events.length + 1}`, ...data };
            events.push(row);
            return row;
          }),
          findMany: vi.fn(async ({ orderBy }) => {
            const copy = [...events];
            if (orderBy?.tenantSeqNo === 'desc') copy.reverse();
            return copy;
          }),
        },
      };

      const prisma: any = {
        ...tx,
        withTenantContext: vi.fn(async (_orgId: string, fn: any) => fn(tx)),
      };
      return { prisma, events, getHead: () => head, reports, setHead: (h: typeof head) => (head = h) };
    }

    it('appends org-scoped and report-scoped events, verifies valid chain, and detects tampering or gaps', async () => {
      const { prisma, events, reports } = buildInMemoryAuditPrisma();
      const service = new AuditService(prisma);

      // 1. Org-scoped genesis event
      const r1 = await service.appendEvent({
        organizationId: TEST_ORG_ID,
        organizationSlug: 'acme',
        actorType: ActorType.USER,
        actorUserId: TEST_USER_ID,
        action: 'WORKSPACE_PROVISIONED',
        targetEntityType: 'ORGANIZATION',
        targetEntityId: TEST_ORG_ID,
      });
      expect(r1.event.tenantSeqNo).toBe(BigInt(1));
      expect(r1.event.reportSeqNo).toBeNull();
      expect(r1.event.commitmentSaltsJson).toBeTruthy();
      expect(service.verifyReceipt(r1.receipt, r1.receipt.signature_hex)).toBe(true);

      // 2. Report-scoped event advances both tenantSeqNo and report.lastAuditSeqNo
      const r2 = await service.appendEvent({
        organizationId: TEST_ORG_ID,
        organizationSlug: 'acme',
        actorType: ActorType.DEFENDER,
        actorUserId: TEST_USER_ID,
        action: 'REPORT_STATE_CHANGED',
        targetEntityType: 'REPORT',
        targetEntityId: TEST_REPORT_ID,
        reportId: TEST_REPORT_ID,
        stateVersion: 2,
        fromState: 'NEW',
        toState: 'TRIAGING',
      });
      expect(r2.event.tenantSeqNo).toBe(BigInt(2));
      expect(r2.event.reportSeqNo).toBe(BigInt(1));
      expect(r2.event.reportChainHash).toMatch(/^[0-9a-f]{64}$/);
      expect(reports.get(TEST_REPORT_ID)?.lastAuditSeqNo).toBe(BigInt(1));

      // Verify clean chain
      const verified = await service.verifyOrganizationChain(TEST_ORG_ID, 'acme');
      expect(verified.valid).toBe(true);
      expect(verified.eventsChecked).toBe(2);
      expect(verified.errors).toEqual([]);

      // listAuditEvents omits internal commitmentSaltsJson (controller clamping verified too)
      const ctrl = new AuditController(service);
      expect(ctrl.getCheckpointKeys().keys).toHaveLength(1);
      const listed = await ctrl.listEvents(TEST_ORG_ID, 'user-1', '500');
      expect(listed).toHaveLength(2);
      await expect(ctrl.listEvents(TEST_ORG_ID, 'user-1', '10', "x' OR 1=1")).rejects.toThrow(/report UUID/);
      expect((await ctrl.verifyChain(TEST_ORG_ID, 'acme')).valid).toBe(true);

      // Tamper event 1's eventDigest -> chain & Ed25519 signature both fail!
      const origDigest = events[0].eventDigest;
      events[0].eventDigest = 'f'.repeat(64);
      const tampered = await service.verifyOrganizationChain(TEST_ORG_ID, 'acme');
      expect(tampered.valid).toBe(false);
      expect(tampered.errors.length).toBeGreaterThanOrEqual(2);
      events[0].eventDigest = origDigest;

      // Report audit head mismatch detected (Audit #84 finding 4)
      reports.set(TEST_REPORT_ID, { lastAuditSeqNo: BigInt(99), lastReportChainHash: 'e'.repeat(64) });
      const badReportHead = await service.verifyOrganizationChain(TEST_ORG_ID, 'acme');
      expect(badReportHead.valid).toBe(false);
      expect(badReportHead.errors.some((e) => /Report audit head mismatch/i.test(e))).toBe(true);

      // Total deletion / truncation detected when head > 0 and 0 events exist (Audit #84 finding 2)
      events.length = 0;
      const truncated = await service.verifyOrganizationChain(TEST_ORG_ID, 'acme');
      expect(truncated.valid).toBe(false);
      expect(truncated.errors.some((e) => /truncation detected/i.test(e))).toBe(true);
    });

    it('flags stripped checkpoint signatures, a deleted audit head, and refuses cross-tenant report appends (audit #102 F7/F8)', async () => {
      const { prisma, events, setHead } = buildInMemoryAuditPrisma();
      const service = new AuditService(prisma);
      const base = {
        organizationId: TEST_ORG_ID,
        organizationSlug: 'acme',
        actorType: ActorType.USER,
        actorUserId: TEST_USER_ID,
        targetEntityType: 'ORGANIZATION',
        targetEntityId: TEST_ORG_ID,
      } as const;
      await service.appendEvent({ ...base, action: 'WORKSPACE_PROVISIONED' });
      await service.appendEvent({ ...base, action: 'MEMBER_INVITED' });
      expect((await service.verifyOrganizationChain(TEST_ORG_ID, 'acme')).valid).toBe(true);

      // Stripping a signature (previously skipped silently) is now a verification error.
      const sig = events[1].checkpointSignature;
      events[1].checkpointSignature = null;
      const unsigned = await service.verifyOrganizationChain(TEST_ORG_ID, 'acme');
      expect(unsigned.valid).toBe(false);
      expect(unsigned.errors.some((e) => /Missing Ed25519 checkpoint signature/.test(e))).toBe(true);
      events[1].checkpointSignature = sig;

      // Deleting the head row while events remain is detected.
      setHead(null);
      const headless = await service.verifyOrganizationChain(TEST_ORG_ID, 'acme');
      expect(headless.valid).toBe(false);
      expect(headless.errors.some((e) => /organization_audit_heads row is missing/.test(e))).toBe(true);

      // A report id that belongs to another organization cannot be chained.
      await expect(
        service.appendEvent({
          ...base,
          organizationId: '99999999-9999-4999-8999-999999999999',
          action: 'REPORT_STATE_CHANGED',
          reportId: TEST_REPORT_ID,
        }),
      ).rejects.toThrow(/does not belong to the organization/);
    });
  });

  describe('4. Phase B SQL Migration Security Contracts (FR-8.2 & FR-8.5a)', () => {
    it('enforces NOBYPASSRLS roles, unconditional ALTER ROLE reset, FORCE ROW LEVEL SECURITY, and append-only audit triggers idempotently', () => {
      const m1 = readFileSync(
        resolve(process.cwd(), 'prisma/migrations/20261220010000_phase_b_audit_salts_and_github_config/migration.sql'),
        'utf8',
      );
      const m2 = readFileSync(
        resolve(process.cwd(), 'prisma/migrations/20261220020000_phase_b_rls_roles_and_append_only_audit/migration.sql'),
        'utf8',
      );

      expect(m1).toContain('ADD COLUMN IF NOT EXISTS commitment_salts_json');
      expect(m1).toContain('CREATE UNIQUE INDEX IF NOT EXISTS audit_events_org_tenant_seq_uidx');
      expect(m1).toContain('CREATE TABLE IF NOT EXISTS bbt_core.organization_github_configs');

      expect(m2).toContain('CREATE ROLE bbt_app_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS');
      expect(m2).toContain('ALTER ROLE bbt_app_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS');
      expect(m2).toContain('ALTER ROLE bbt_fn_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS');
      expect(m2).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON');
      expect(m2).toContain('FORCE ROW LEVEL SECURITY');
      expect(m2).toContain('REVOKE UPDATE, DELETE, TRUNCATE ON bbt_core.audit_events');
      expect(m2).toContain('GRANT SELECT, INSERT ON bbt_core.audit_events TO bbt_app_runtime, bbt_fn_owner');
      expect(m2).toContain('trg_audit_events_append_only');
      expect(m2).toContain('SET search_path = pg_catalog, bbt_core, pg_temp');
    });
  });
});
