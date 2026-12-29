import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import * as openpgp from 'openpgp';
import { KeyLifecycleService } from './key-lifecycle.service.js';

describe('KeyLifecycleService (FR-3.7 Defender Offboarding & Re-wrap, FR-3.8 Recovery Key Rotation)', () => {
  const orgId = '11111111-1111-4111-8111-111111111111';
  const progId = '22222222-2222-4222-8222-222222222222';
  const defId = '33333333-3333-4333-8333-333333333333';
  const offboardedUserId = '44444444-4444-4444-8444-444444444444';
  const activeUserId = '55555555-5555-4555-8555-555555555555';
  const reportId = '66666666-6666-4666-8666-666666666666';

  let prisma: any;
  let auditService: any;
  let service: KeyLifecycleService;

  beforeEach(() => {
    prisma = {
      programDefender: {
        findFirst: vi.fn(), update: vi.fn(), count: vi.fn(async () => 1),
        // What the database holds: one active defender with one active key.
        findMany: vi.fn(async () => [{ userId: activeUserId, user: { keys: [{ fingerprint: 'B'.repeat(64) }] } }]),
      },
      program: { findFirst: vi.fn(), update: vi.fn() },
      report: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
      reportRecipient: { deleteMany: vi.fn(), createMany: vi.fn() },
      discussionMessage: { updateMany: vi.fn() },
      cvssAssessmentHistory: { updateMany: vi.fn() },
      remediationRecord: { updateMany: vi.fn() },
      retestEvidence: { updateMany: vi.fn() },
      reportTransitionJustification: { updateMany: vi.fn() },
    };
    prisma.withTenantContext = vi.fn(async (_org: string, fn: (tx: any) => Promise<any>) => fn(prisma));
    auditService = { appendEvent: vi.fn().mockResolvedValue({}) };
    service = new KeyLifecycleService(prisma, auditService);
  });

  it('FR-3.7: offboards defender, increments recipientSetVersion, deletes REPORT_RECIPIENT rows, and appends audit event', async () => {
    prisma.programDefender.findFirst.mockResolvedValueOnce({
      id: defId,
      userId: offboardedUserId,
      programId: progId,
    });
    prisma.programDefender.update.mockResolvedValueOnce({ id: defId, isActive: false });
    prisma.program.update.mockResolvedValueOnce({ id: progId, recipientSetVersion: 2 });
    prisma.report.findMany.mockResolvedValueOnce([{ id: reportId }]);
    prisma.reportRecipient.deleteMany.mockResolvedValueOnce({ count: 2 });

    const res = await service.offboardProgramDefender(orgId, progId, defId, activeUserId, 'ORG_OWNER');
    expect(res.success).toBe(true);
    expect(res.recipientSetVersion).toBe(2);
    expect(res.removedRecipients).toBe(2);
    expect(res.affectedReportIds).toEqual([reportId]);
    expect(auditService.appendEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'DEFENDER_OFFBOARDED' }),
      expect.anything(),
    );

    await expect(
      service.offboardProgramDefender(orgId, progId, defId, activeUserId, 'ORG_DEFENDER'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('FR-3.8: rotates Master Recovery Public Key for ORG_OWNER with RFC 9580 v6 validation and rejects non-owners or mismatched fingerprint', async () => {
    const { publicKey } = await openpgp.generateKey({
      type: 'curve25519',
      userIDs: [{ name: 'Recovery', email: 'recovery@bbt.local' }],
      config: { v6Keys: true, aeadProtect: true },
    });
    const parsed = await openpgp.readKey({ armoredKey: publicKey });
    const fp = parsed.getFingerprint().toLowerCase();

    prisma.program.findFirst.mockResolvedValueOnce({ id: progId, recipientSetVersion: 2 });
    prisma.program.update.mockResolvedValueOnce({ id: progId, slug: 'core', recipientSetVersion: 3 });

    const res = await service.rotateProgramRecoveryKey(orgId, progId, activeUserId, 'ORG_OWNER', {
      newRecoveryPublicKeyArmor: publicKey,
      expectedFingerprint: fp,
    });
    expect(res.success).toBe(true);
    expect(res.recoveryKeyFingerprint).toBe(fp);
    expect(res.recipientSetVersion).toBe(3);

    await expect(
      service.rotateProgramRecoveryKey(orgId, progId, activeUserId, 'ORG_ADMIN', {
        newRecoveryPublicKeyArmor: publicKey,
      }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.rotateProgramRecoveryKey(orgId, progId, activeUserId, 'ORG_OWNER', {
        newRecoveryPublicKeyArmor: publicKey,
        expectedFingerprint: 'f'.repeat(64),
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('G-33: refuses to remove the last person who can read a program, before any access is taken away', async () => {
    prisma.programDefender.findFirst.mockResolvedValueOnce({ id: defId, userId: offboardedUserId, programId: progId });
    prisma.program.update.mockResolvedValueOnce({ id: progId, recipientSetVersion: 2 });
    prisma.programDefender.count.mockResolvedValueOnce(0);
    await expect(service.offboardProgramDefender(orgId, progId, defId, activeUserId, 'ORG_OWNER')).rejects.toThrow(/only person/);
    expect(prisma.reportRecipient.deleteMany).not.toHaveBeenCalled();
    expect(auditService.appendEvent).not.toHaveBeenCalled();
  });

  it('FR-3.7: re-wraps report keys for active recipients, rejects stale recipientSetVersion (409), and blocks offboarded userId', async () => {
    const messageId = '77777777-7777-4777-8777-777777777777';
    prisma.report.findFirst.mockResolvedValue({
      id: reportId,
      programId: progId,
      stateVersion: 1,
      rejectionReasonCiphertext: null,
      riskRationaleCiphertext: null,
      messages: [{ id: messageId }],
      attachments: [],
      cvssHistory: [],
      remediations: [],
      retests: [],
      transitionJustifications: [],
    });
    prisma.program.findFirst.mockResolvedValue({
      id: progId,
      recipientSetVersion: 3,
    });

    // Stale version -> 409
    await expect(
      service.rewrapReportKeys(orgId, reportId, activeUserId, 'ORG_OWNER', {
        targetRecipientSetVersion: 2,
        titleCiphertext: '-----BEGIN PGP MESSAGE-----\nT\n-----END PGP MESSAGE-----',
        encryptedPayload: '-----BEGIN PGP MESSAGE-----\nB\n-----END PGP MESSAGE-----',
        payloadBodySha256: 'a'.repeat(64),
        recipients: [{ userId: activeUserId, keyFingerprint: 'b'.repeat(64), recipientLane: 'CLASS_B', wrappedSessionKey: 'pkesk' }],
      }),
    ).rejects.toThrow(ConflictException);

    // Offboarded defender in recipients -> 400
    await expect(
      service.rewrapReportKeys(orgId, reportId, activeUserId, 'ORG_OWNER', {
        targetRecipientSetVersion: 3,
        titleCiphertext: '-----BEGIN PGP MESSAGE-----\nT\n-----END PGP MESSAGE-----',
        encryptedPayload: '-----BEGIN PGP MESSAGE-----\nB\n-----END PGP MESSAGE-----',
        payloadBodySha256: 'a'.repeat(64),
        recipients: [{ userId: offboardedUserId, keyFingerprint: 'b'.repeat(64), recipientLane: 'CLASS_B', wrappedSessionKey: 'pkesk' }],
        rewrappedMessages: [{ id: messageId, encryptedBody: '-----BEGIN PGP MESSAGE-----\nM\n-----END PGP MESSAGE-----', bodySha256: 'c'.repeat(64) }],
      }),
    ).rejects.toThrow(BadRequestException);

    // Missing a child from the authoritative inventory must abort before any writes.
    await expect(
      service.rewrapReportKeys(orgId, reportId, activeUserId, 'ORG_OWNER', {
        targetRecipientSetVersion: 3,
        titleCiphertext: '-----BEGIN PGP MESSAGE-----\nT\n-----END PGP MESSAGE-----',
        encryptedPayload: '-----BEGIN PGP MESSAGE-----\nB\n-----END PGP MESSAGE-----',
        payloadBodySha256: 'a'.repeat(64),
        recipients: [{ userId: activeUserId, keyFingerprint: 'b'.repeat(64), recipientLane: 'CLASS_B', wrappedSessionKey: 'pkesk' }],
      }),
    ).rejects.toThrow(ConflictException);
    expect(prisma.report.update).not.toHaveBeenCalled();

    // Valid active recipient re-wrap -> succeeds
    prisma.report.update.mockResolvedValueOnce({ id: reportId, stateVersion: 2 });
    prisma.reportRecipient.deleteMany.mockResolvedValueOnce({ count: 1 });
    prisma.reportRecipient.createMany.mockResolvedValueOnce({ count: 1 });
    prisma.discussionMessage.updateMany.mockResolvedValueOnce({ count: 1 });

    const ok = await service.rewrapReportKeys(orgId, reportId, activeUserId, 'ORG_OWNER', {
      targetRecipientSetVersion: 3,
      titleCiphertext: '-----BEGIN PGP MESSAGE-----\nT\n-----END PGP MESSAGE-----',
      encryptedPayload: '-----BEGIN PGP MESSAGE-----\nB\n-----END PGP MESSAGE-----',
      payloadBodySha256: 'a'.repeat(64),
      recipients: [{ userId: activeUserId, keyFingerprint: 'b'.repeat(64), recipientLane: 'CLASS_B', wrappedSessionKey: 'pkesk' }],
      rewrappedMessages: [{ id: messageId, encryptedBody: '-----BEGIN PGP MESSAGE-----\nM\n-----END PGP MESSAGE-----', bodySha256: 'c'.repeat(64) }],
    });
    expect(ok.success).toBe(true);
    expect(ok.stateVersion).toBe(2);
    expect(ok.rewrappedMessageCount).toBe(1);
    expect(auditService.appendEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'REPORT_KEY_REWRAPPED' }),
      expect.anything(),
    );
  });

  it('FR-3.8: replaces every ciphertext the report holds and refuses partial or injected re-wraps', async () => {
    const PGP = (x: string) => `-----BEGIN PGP MESSAGE-----\n${x}\n-----END PGP MESSAGE-----`;
    const cvssId = '88888888-8888-4888-8888-888888888888';
    const remId = '99999999-9999-4999-8999-999999999999';
    const retestId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const justId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    prisma.report.findFirst.mockResolvedValue({
      id: reportId,
      programId: progId,
      stateVersion: 4,
      rejectionReasonCiphertext: PGP('old reason'),
      riskRationaleCiphertext: null,
      messages: [],
      attachments: [],
      cvssHistory: [{ id: cvssId, internalNotesCiphertext: PGP('old notes') }],
      remediations: [{ id: remId, configArtifactCiphertext: null, remediationNotesCiphertext: PGP('old fix') }],
      retests: [{ id: retestId, verificationNotesCiphertext: PGP('old retest') }],
      transitionJustifications: [{ id: justId }],
    });
    prisma.program.findFirst.mockResolvedValue({ id: progId, recipientSetVersion: 3 });
    const base = {
      targetRecipientSetVersion: 3,
      titleCiphertext: PGP('T'),
      encryptedPayload: PGP('B'),
      payloadBodySha256: 'a'.repeat(64),
      recipients: [{ userId: activeUserId, keyFingerprint: 'b'.repeat(64), recipientLane: 'CLASS_B', wrappedSessionKey: 'pkesk' }],
      rejectionReasonCiphertext: PGP('new reason'),
      rewrappedCvssHistory: [{ id: cvssId, explanationCiphertext: PGP('e'), internalNotesCiphertext: PGP('new notes') }],
      rewrappedRemediations: [{ id: remId, remediationNotesCiphertext: PGP('new fix') }],
      rewrappedRetestEvidence: [{ id: retestId, verificationNotesCiphertext: PGP('new retest') }],
      rewrappedJustifications: [{ id: justId, justificationCiphertext: PGP('new justification') }],
    };
    const call = (dto: Record<string, unknown>) => service.rewrapReportKeys(orgId, reportId, activeUserId, 'ORG_OWNER', dto as any);

    // Audit #184 F1: only a key the database knows as this defender's counts, whatever the request says.
    const entry = base.recipients[0];
    for (const forged of [{ ...entry, userId: null }, { ...entry, userId: undefined }, { ...entry, keyFingerprint: 'c'.repeat(64) }, { ...entry, userId: offboardedUserId }]) {
      await expect(call({ ...base, recipients: [entry, forged] })).rejects.toThrow(/not an active key/);
    }

    // Leaving any existing ciphertext behind would keep it readable by the old key set.
    await expect(call({ ...base, rejectionReasonCiphertext: undefined })).rejects.toThrow(ConflictException);
    await expect(call({ ...base, rewrappedCvssHistory: [{ id: cvssId, explanationCiphertext: PGP('e') }] })).rejects.toThrow(ConflictException);
    await expect(call({ ...base, rewrappedRetestEvidence: undefined })).rejects.toThrow(ConflictException);
    await expect(call({ ...base, rewrappedRetestEvidence: [{ id: retestId, verificationNotesCiphertext: 'plain words' }] })).rejects.toThrow(ConflictException);
    // Fields that are empty cannot be filled in by a re-wrap.
    await expect(call({ ...base, riskRationaleCiphertext: PGP('new') })).rejects.toThrow(BadRequestException);
    await expect(call({ ...base, titleCiphertext: 'plain title' })).rejects.toThrow(BadRequestException);
    // Class C transition justifications are part of the inventory too.
    await expect(call({ ...base, rewrappedJustifications: undefined })).rejects.toThrow(ConflictException);
    await expect(call({ ...base, rewrappedJustifications: [{ id: justId, justificationCiphertext: 'plain' }] })).rejects.toThrow(BadRequestException);
    expect(prisma.report.update).not.toHaveBeenCalled();

    prisma.report.update.mockResolvedValueOnce({ id: reportId, stateVersion: 5 });
    prisma.reportRecipient.deleteMany.mockResolvedValueOnce({ count: 1 });
    prisma.reportRecipient.createMany.mockResolvedValueOnce({ count: 1 });
    prisma.cvssAssessmentHistory.updateMany.mockResolvedValueOnce({ count: 1 });
    prisma.remediationRecord.updateMany.mockResolvedValueOnce({ count: 1 });
    prisma.retestEvidence.updateMany.mockResolvedValueOnce({ count: 1 });
    prisma.reportTransitionJustification.updateMany.mockResolvedValueOnce({ count: 1 });
    const ok = await call(base);
    expect(ok.versionManifest.updatedObjects).toMatchObject({ cvssHistory: 1, remediations: 1, retestEvidence: 1 });
    expect(prisma.report.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ rejectionReasonCiphertext: PGP('new reason'), riskRationaleCiphertext: null, reportRecipientVersion: 3 }) }),
    );
    expect(prisma.reportTransitionJustification.updateMany).toHaveBeenCalledWith({
      where: { id: justId, reportId },
      data: { justificationCiphertext: PGP('new justification') },
    });
    expect(prisma.cvssAssessmentHistory.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ internalNotesCiphertext: PGP('new notes') }) }),
    );
    expect(prisma.remediationRecord.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { configArtifactCiphertext: null, remediationNotesCiphertext: PGP('new fix') } }),
    );
    expect(prisma.retestEvidence.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: retestId, reportId }, data: { verificationNotesCiphertext: PGP('new retest') } }),
    );
  });
});
