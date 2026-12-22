import { describe, it, expect, vi, beforeAll } from 'vitest';
import { ConflictException, InternalServerErrorException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ReportState } from '@prisma/client';
import { createHash } from 'node:crypto';
import * as openpgp from 'openpgp';
import { GuestReportsService } from './guest-reports.service.js';
import { buildCanonicalGuestPopMessage, GuestPopPayloadInput } from '../crypto/guest-signature.helper.js';
import { parseOpenPgpV6EncryptedMessage } from '../crypto/openpgp-envelope.helper.js';

/**
 * Follow-up to audit 104 / handoff #105. Unlike phase-e.spec.ts, the transaction client here is a
 * different object from the root client, so "runs inside the tenant transaction" is actually proven.
 */
const ORG_ID = '11111111-1111-4111-8111-111111111111';
const REPORT_ID = '22222222-2222-4222-8222-222222222222';
const GUEST_ACTOR_ID = '33333333-3333-4333-8333-333333333333';
const REM_OLD = '44444444-4444-4444-8444-444444444444';
const REM_ACTIVE = '55555555-5555-4555-8555-555555555555';
const RAW_TOKEN = 'a'.repeat(64);
const TOKEN_HASH = createHash('sha256').update(RAW_TOKEN).digest('hex');

describe('GuestReportsService hardening (FR-1.6f lock order, active remediation, fail-closed audit)', () => {
  let guestPub: string;
  let guestPriv: string;
  let enc: string;
  let encSha: string;

  beforeAll(async () => {
    const cfg: openpgp.PartialConfig = { v6Keys: true, aeadProtect: true };
    const g = await openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'g', email: 'g@anon.invalid' }], format: 'armored', config: cfg });
    guestPub = g.publicKey;
    guestPriv = g.privateKey;
    enc = String(
      await openpgp.encrypt({
        message: await openpgp.createMessage({ text: 'fix confirmed' }),
        encryptionKeys: await openpgp.readKey({ armoredKey: guestPub }),
        format: 'armored',
        config: cfg,
      }),
    );
    encSha = parseOpenPgpV6EncryptedMessage(enc).seipdv2BodySha256;
  });

  async function sign(input: GuestPopPayloadInput): Promise<string> {
    return String(
      await openpgp.sign({
        message: await openpgp.createMessage({ text: buildCanonicalGuestPopMessage(input) }),
        signingKeys: await openpgp.readPrivateKey({ armoredKey: guestPriv }),
        detached: true,
        format: 'armored',
      }),
    );
  }

  /** Root client (lookup only) + separate tx client; every tx call is recorded in order. */
  function harness(opts: { lockRows?: [number, number]; remediationAttemptNo?: number; remediationStatus?: string; state?: ReportState; lockedTokenHash?: string } = {}) {
    const order: string[] = [];
    const [orgRows, repRows] = opts.lockRows ?? [1, 1];
    const rec = <T>(name: string, value: T) => vi.fn(async () => (order.push(name), value));
    const tx: any = {
      $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
        const sql = strings.join('');
        if (sql.includes('bbt_core.organizations') && sql.includes('FOR UPDATE')) {
          order.push('lock:organizations');
          return Array.from({ length: orgRows }, () => ({ id: ORG_ID }));
        }
        if (sql.includes('bbt_core.reports') && sql.includes('FOR UPDATE')) {
          order.push('lock:reports');
          return Array.from({ length: repRows }, () => ({ id: REPORT_ID, guest_token_hash: opts.lockedTokenHash ?? TOKEN_HASH }));
        }
        throw new Error(`unexpected tx SQL: ${sql}`);
      }),
      // FR-8.4: Priority-0 marker and the researcher-response savepoint (not part of the lock order).
      $executeRaw: vi.fn(async (strings: TemplateStringsArray) => {
        const sql = strings.join('');
        if (sql.includes('SAVEPOINT')) order.push(sql.trim().split(/\s+/).slice(0, 2).join(' ').toLowerCase());
        return 1;
      }),
      guestMutationNonce: { findUnique: rec('nonce:check', null), create: rec('nonce:insert', {}) },
      report: {
        findFirst: rec('report:read', {
          id: REPORT_ID,
          organizationId: ORG_ID,
          guestActorId: GUEST_ACTOR_ID,
          state: opts.state ?? ReportState.RETEST_PENDING,
          stateVersion: 3,
          remediationAttemptNo: opts.remediationAttemptNo ?? 2,
        }),
        updateMany: rec('report:update', { count: 1 }),
      },
      remediationRecord: {
        findFirst: vi.fn(async ({ where }: any) => {
          order.push('remediation:read');
          if (where.id === REM_OLD) return { id: REM_OLD, attemptNo: 1 };
          if (where.id === REM_ACTIVE) return { id: REM_ACTIVE, attemptNo: 2, status: opts.remediationStatus ?? 'DEPLOYED' };
          return null;
        }),
        updateMany: rec('remediation:update', { count: 1 }),
      },
      retestEvidence: { create: rec('evidence:insert', { id: 'e1', attemptNo: 2, fixConfirmed: true, createdAt: new Date() }) },
      discussionMessage: { create: rec('comment:insert', { id: 'm1', lane: 'RESEARCHER_ORG', senderActorType: 'GUEST', createdAt: new Date() }) },
    };
    const root: any = {
      $queryRaw: vi.fn(async () => [
        {
          report_id: REPORT_ID,
          organization_id: ORG_ID,
          organization_slug: 'acme',
          guest_actor_id: GUEST_ACTOR_ID,
          guest_token_hash: TOKEN_HASH,
          guest_public_key: guestPub,
          state: opts.state ?? ReportState.RETEST_PENDING,
          state_version: 3,
        },
      ]),
      withTenantContext: vi.fn(async (orgId: string, fn: (t: unknown) => unknown) => {
        expect(orgId).toBe(ORG_ID);
        return fn(tx);
      }),
    };
    const audit = { appendEvent: vi.fn(async (_e: unknown, client: unknown) => (expect(client).toBe(tx), order.push('audit:append'), {})) };
    return { root, tx, audit, order };
  }

  function window() {
    const now = Date.now();
    return { issuedAt: new Date(now).toISOString(), expiresAt: new Date(now + 120_000).toISOString() };
  }

  async function verify(
    remediationRecordId: string,
    nonce = '0123456789abcdef0123456789abcdef',
    action: 'VERIFIED_RESEARCHER' | 'RETEST_FAILED' = 'VERIFIED_RESEARCHER',
  ) {
    const w = window();
    const sig = await sign({ reportId: REPORT_ID, stateVersion: 3, action, remediationRecordId, payloadSha256: encSha, nonce, ...w });
    return {
      sig,
      dto: { action, stateVersion: 3, remediationRecordId, payloadSha256: encSha, encryptedBody: enc, nonce, ...w },
    };
  }

  it('locks organizations then reports before the nonce check, and writes + audits inside the same tx', async () => {
    const h = harness();
    const { sig, dto } = await verify(REM_ACTIVE);
    const res = await new GuestReportsService(h.root, h.audit as any).mutateGuestReport(REPORT_ID, RAW_TOKEN, sig, dto);
    expect(res.state).toBe(ReportState.VERIFIED_RESEARCHER);
    expect(h.order).toEqual([
      'lock:organizations',
      'lock:reports',
      'nonce:check',
      'report:read',
      // FR-8.4: the retest write runs in a savepoint so a quota refusal can pause the deadline instead.
      'savepoint bbt_researcher_response',
      'remediation:read',
      'evidence:insert',
      'remediation:update',
      'report:update',
      'audit:append',
      'nonce:insert',
      'release savepoint',
    ]);
    // The only root-client query is the non-locking SECURITY DEFINER context lookup.
    expect(h.root.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('refuses a retest of a fix nobody has recorded as deployed', async () => {
    const h = harness({ remediationStatus: 'PROPOSED' });
    const { sig, dto } = await verify(REM_ACTIVE);
    await expect(new GuestReportsService(h.root, h.audit as any).mutateGuestReport(REPORT_ID, RAW_TOKEN, sig, dto)).rejects.toThrow(
      ConflictException,
    );
    expect(h.order).not.toContain('report:update');
  });

  it('rejects a retest bound to an earlier (non-active) remediation attempt (FR-1.6f.2)', async () => {
    const h = harness({ remediationAttemptNo: 2 });
    const { sig, dto } = await verify(REM_OLD);
    await expect(new GuestReportsService(h.root, h.audit as any).mutateGuestReport(REPORT_ID, RAW_TOKEN, sig, dto)).rejects.toThrow(
      ConflictException,
    );
    expect(h.order).not.toContain('evidence:insert');
    expect(h.order).not.toContain('report:update');
    expect(h.audit.appendEvent).not.toHaveBeenCalled();
  });

  it.each([
    ['organization row', [0, 1] as [number, number]],
    ['report row', [1, 0] as [number, number]],
  ])('fails closed when the %s lock returns no row (RLS-hidden or deleted)', async (_label, lockRows) => {
    const h = harness({ lockRows });
    const { sig, dto } = await verify(REM_ACTIVE);
    await expect(new GuestReportsService(h.root, h.audit as any).mutateGuestReport(REPORT_ID, RAW_TOKEN, sig, dto)).rejects.toThrow(
      NotFoundException,
    );
    expect(h.order).not.toContain('nonce:check');
  });

  it('refuses guest mutations and rotation when the audit ledger is not wired (no silent unaudited write)', async () => {
    const h = harness();
    const { sig, dto } = await verify(REM_ACTIVE);
    const svc = new GuestReportsService(h.root);
    await expect(svc.mutateGuestReport(REPORT_ID, RAW_TOKEN, sig, dto)).rejects.toThrow(InternalServerErrorException);
    const w = window();
    const nonce = 'fedcba9876543210fedcba9876543210';
    const rotSig = await sign({ reportId: REPORT_ID, stateVersion: 3, action: 'ROTATE_GUEST_TOKEN', remediationRecordId: null, payloadSha256: '0'.repeat(64), nonce, ...w });
    await expect(svc.rotateGuestToken(REPORT_ID, rotSig, { stateVersion: 3, payloadSha256: '0'.repeat(64), nonce, ...w })).rejects.toThrow(
      InternalServerErrorException,
    );
    expect(h.root.withTenantContext).not.toHaveBeenCalled();
  });

  it('rejects a bearer token revoked by a rotation that committed while the request waited for the lock', async () => {
    // Pre-transaction lookup still shows the old hash; the locked row carries the rotated one.
    const h = harness({ lockedTokenHash: createHash('sha256').update('rotated').digest('hex') });
    const { sig, dto } = await verify(REM_ACTIVE);
    await expect(new GuestReportsService(h.root, h.audit as any).mutateGuestReport(REPORT_ID, RAW_TOKEN, sig, dto)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(h.order).toEqual(['lock:organizations', 'lock:reports']);
    expect(h.audit.appendEvent).not.toHaveBeenCalled();
  });

  it('RETEST_FAILED loops back to ACCEPTED with fixConfirmed=false evidence and a RETEST_FAILED audit row', async () => {
    const h = harness();
    const { sig, dto } = await verify(REM_ACTIVE, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'RETEST_FAILED');
    const res = await new GuestReportsService(h.root, h.audit as any).mutateGuestReport(REPORT_ID, RAW_TOKEN, sig, dto);
    expect(res).toMatchObject({ action: 'RETEST_FAILED', state: ReportState.ACCEPTED, stateVersion: 4 });
    expect(h.tx.retestEvidence.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ fixConfirmed: false, verifierGuestActorId: GUEST_ACTOR_ID }) }),
    );
    expect(h.tx.report.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ state: ReportState.ACCEPTED }) }),
    );
    expect(h.audit.appendEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'RETEST_FAILED', fromState: ReportState.RETEST_PENDING, toState: ReportState.ACCEPTED }),
      h.tx,
    );
  });
});
