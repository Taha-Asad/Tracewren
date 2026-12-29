import { describe, it, expect, vi, beforeAll } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { ActorType, MembershipRole, OperationalLabel, ReportState } from '@prisma/client';
import * as openpgp from 'openpgp';
import { ReportsService } from './reports.service.js';
import { CvssService } from '../cvss/cvss.service.js';

const ORG = '11111111-1111-4111-8111-111111111111';
const REPORT = '22222222-2222-4222-8222-222222222222';
const DEFENDER = '33333333-3333-4333-8333-333333333333';
const HUNTER = '44444444-4444-4444-8444-444444444444';
const REM = '55555555-5555-4555-8555-555555555555';

let encryptedNotes: string;

beforeAll(async () => {
  const { publicKey } = await openpgp.generateKey({
    type: 'curve25519',
    userIDs: [{ name: 'Verifier' }],
    format: 'object',
    config: { v6Keys: true, aeadProtect: true },
  });
  encryptedNotes = String(
    await openpgp.encrypt({
      message: await openpgp.createMessage({ text: 'Fix confirmed on staging.' }),
      encryptionKeys: publicKey,
      config: { v6Keys: true, aeadProtect: true },
    }),
  );
});

function setup(rem: { id: string; attemptNo: number; status: string } | null = { id: REM, attemptNo: 2, status: 'DEPLOYED' }) {
  const audit = { appendEvent: vi.fn().mockResolvedValue({}) };
  const prisma: any = {
    report: {
      findFirst: vi.fn().mockResolvedValue({
        id: REPORT,
        organizationId: ORG,
        state: ReportState.RETEST_PENDING,
        stateVersion: 7,
        operationalLabel: OperationalLabel.INJECTION_VULNERABILITY,
        assetScope: 'api.acme.test',
        cvssVector: null,
        cvssScore: null,
        cvssSuggested: null,
        hunterId: HUNTER,
        remediationAttemptNo: 2,
        capacityDeadlinePaused: false,
        slaRemediationDue: new Date(),
        retestTimeoutDue: null,
        infoTimeoutDue: null,
        recipients: [{ userId: DEFENDER }],
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    remediationRecord: {
      findFirst: vi.fn().mockResolvedValue(rem),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    retestEvidence: { create: vi.fn().mockResolvedValue({ id: 'ev-1' }) },
    user: { findUnique: vi.fn().mockResolvedValue({ email: 'hunter@research.test' }) },
    notificationOutbox: { create: vi.fn().mockResolvedValue({ id: 'ob-1' }) },
  };
  prisma.withTenantContext = vi.fn(async (_org: string, fn: any) => fn(prisma));
  prisma.$executeRaw ??= vi.fn().mockResolvedValue(1); // FR-8.4 Priority-0 marker
  const svc = new ReportsService(prisma, new CvssService(), audit as any);
  return { svc, prisma, audit };
}

const defender = { userId: DEFENDER, role: MembershipRole.ORG_DEFENDER };

describe('Remediation closures bind to the active attempt (FR-7.2, FR-7.4)', () => {
  it('VERIFIED_INTERNAL records evidence, marks the attempt VERIFIED and audits the binding in one transaction', async () => {
    const { svc, prisma, audit } = setup();
    const res = await svc.transitionReportState(REPORT, ORG, 'acme', defender, {
      targetState: ReportState.VERIFIED_INTERNAL,
      expectedStateVersion: 7,
      remediationRecordId: REM,
      verificationNotesCiphertext: encryptedNotes,
      verifierAuthoredFix: true,
    });
    expect(res).toMatchObject({ toState: ReportState.VERIFIED_INTERNAL, stateVersion: 8 });
    expect(prisma.retestEvidence.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        remediationRecordId: REM,
        attemptNo: 2,
        verifierActorType: ActorType.DEFENDER,
        verifierUserId: DEFENDER,
        fixConfirmed: true,
        verifierAuthoredFix: true,
        verificationNotesCiphertext: encryptedNotes,
      }),
    });
    expect(prisma.remediationRecord.updateMany).toHaveBeenCalledWith({ where: { id: REM, status: 'DEPLOYED' }, data: { status: 'VERIFIED' } });
    // FR-5.3: the researcher gets a Class A notice of the state change in the same transaction.
    const outbox = prisma.notificationOutbox.create.mock.calls[0][0].data;
    expect(outbox).toMatchObject({ eventType: 'REPORT_STATE_CHANGED', recipientEmail: 'hunter@research.test' });
    expect(JSON.parse(outbox.payloadJson)).toEqual(expect.objectContaining({ fromState: ReportState.RETEST_PENDING, toState: ReportState.VERIFIED_INTERNAL }));
    expect(outbox.payloadJson).not.toContain('BEGIN PGP');
    expect(audit.appendEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'VERIFIED_INTERNAL', remediationRecordId: REM, remediationAttemptNo: 2 }),
      prisma,
    );
    expect(prisma.withTenantContext).toHaveBeenCalledTimes(1);
  });

  it('RETEST_FAILED loops back to ACCEPTED and marks the attempt FAILED', async () => {
    const { svc, prisma } = setup();
    await svc.transitionReportState(REPORT, ORG, 'acme', defender, {
      targetState: ReportState.ACCEPTED,
      expectedStateVersion: 7,
      remediationRecordId: REM,
      verificationNotesCiphertext: encryptedNotes,
    });
    expect(prisma.retestEvidence.create.mock.calls[0][0].data).toMatchObject({ fixConfirmed: false, verifierAuthoredFix: false });
    expect(prisma.remediationRecord.updateMany.mock.calls[0][0].data).toEqual({ status: 'FAILED' });
    // FR-8.4: a RETEST_FAILED loopback is on the Priority-0 allowlist.
    const settings = prisma.$executeRaw.mock.calls.map((c: any[]) => (c[0] as string[]).join('?'));
    expect(settings.some((sql: string) => sql.includes("'app.quota_priority0', 'ON'"))).toBe(true);
  });

  it('the submitting hunter confirming the fix is recorded as HUNTER evidence', async () => {
    const { svc, prisma } = setup();
    await svc.transitionReportState(REPORT, ORG, 'acme', { userId: HUNTER }, {
      targetState: ReportState.VERIFIED_RESEARCHER,
      expectedStateVersion: 7,
      remediationRecordId: REM,
      verificationNotesCiphertext: encryptedNotes,
    });
    expect(prisma.retestEvidence.create.mock.calls[0][0].data).toMatchObject({ verifierActorType: ActorType.HUNTER, fixConfirmed: true });
  });

  it('rejects a closure without a remediationRecordId, with plaintext notes, or bound to a stale attempt', async () => {
    const base = { targetState: ReportState.VERIFIED_INTERNAL, expectedStateVersion: 7, verifierAuthoredFix: false };

    let s = setup();
    await expect(
      s.svc.transitionReportState(REPORT, ORG, 'acme', defender, { ...base, verificationNotesCiphertext: encryptedNotes }),
    ).rejects.toThrow(BadRequestException);

    s = setup();
    await expect(
      s.svc.transitionReportState(REPORT, ORG, 'acme', defender, { ...base, remediationRecordId: REM, verificationNotesCiphertext: 'looks fixed to me' }),
    ).rejects.toThrow(/OpenPGP v6/);

    for (const rem of [null, { id: REM, attemptNo: 1, status: 'DEPLOYED' }, { id: REM, attemptNo: 2, status: 'PROPOSED' }]) {
      s = setup(rem);
      await expect(
        s.svc.transitionReportState(REPORT, ORG, 'acme', defender, { ...base, remediationRecordId: REM, verificationNotesCiphertext: encryptedNotes }),
      ).rejects.toThrow(ConflictException);
      expect(s.prisma.report.updateMany).not.toHaveBeenCalled();
      expect(s.prisma.retestEvidence.create).not.toHaveBeenCalled();
    }
  });

  it('rolls back when the attempt is finalized concurrently', async () => {
    const s = setup();
    s.prisma.remediationRecord.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      s.svc.transitionReportState(REPORT, ORG, 'acme', defender, {
        targetState: ReportState.VERIFIED_INTERNAL,
        expectedStateVersion: 7,
        remediationRecordId: REM,
        verificationNotesCiphertext: encryptedNotes,
        verifierAuthoredFix: false,
      }),
    ).rejects.toThrow(ConflictException);
    expect(s.audit.appendEvent).not.toHaveBeenCalled();
  });
});
