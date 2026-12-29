import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { ReportState } from '@prisma/client';
import {
  assertTransitionCiphertexts,
  lockDuplicatePair,
  recordTransitionSideEffects,
  requiresStoredJustification,
} from './transition-side-effects.js';

const base = {
  organizationId: 'org-1',
  reportId: 'rep-1',
  displayId: 'COR-01',
  operationalLabel: 'INJECTION_VULNERABILITY',
  hunterId: 'hunter-1',
  actorUserId: 'def-1',
  action: 'REOPEN_REGRESSION',
  fromState: ReportState.VERIFIED_INTERNAL,
  toState: ReportState.TRIAGING,
  stateVersion: 9,
  now: new Date('2026-12-21T00:00:00.000Z'),
};

function mockTx() {
  return {
    $queryRaw: vi.fn(),
    reportTransitionJustification: { create: vi.fn().mockResolvedValue({ id: 'j-1' }) },
    user: { findUnique: vi.fn().mockResolvedValue({ email: 'hunter@research.test' }) },
    notificationOutbox: { create: vi.fn().mockResolvedValue({ id: 'ob-1' }) },
  };
}

describe('transition side effects (FR-5.3, FR-5.5a, FR-7.4, FR-7.6)', () => {
  it('rejects plaintext in encrypted transition fields', () => {
    expect(() => assertTransitionCiphertexts({ rejectionReasonCiphertext: 'out of scope, sorry' })).toThrow(BadRequestException);
    expect(() => assertTransitionCiphertexts({ auditJustificationCiphertext: 'regressed in 2.3' })).toThrow(/auditJustificationCiphertext/);
    expect(() => assertTransitionCiphertexts({})).not.toThrow();
  });

  it('keeps justifications only where the SRS makes them mandatory', () => {
    expect(requiresStoredJustification(ReportState.DUPLICATE, ReportState.TRIAGING)).toBe(true);
    expect(requiresStoredJustification(ReportState.RETEST_PENDING, ReportState.CLOSED_UNVERIFIED_TIMEOUT)).toBe(true);
    expect(requiresStoredJustification(ReportState.NEED_MORE_INFO, ReportState.TRIAGING)).toBe(false);
    expect(requiresStoredJustification(ReportState.TRIAGING, ReportState.ACCEPTED)).toBe(false);
  });

  it('stores the reopen justification and notifies the researcher with Class A fields only', async () => {
    const tx = mockTx();
    await recordTransitionSideEffects(tx as never, { ...base, auditJustificationCiphertext: '-----BEGIN PGP MESSAGE-----x' });
    expect(tx.reportTransitionJustification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ reportId: 'rep-1', stateVersion: 9, justificationCiphertext: '-----BEGIN PGP MESSAGE-----x' }),
    });
    const outbox = tx.notificationOutbox.create.mock.calls[0][0].data;
    expect(outbox.recipientEmail).toBe('hunter@research.test');
    expect(outbox.payloadJson).not.toContain('PGP');
    expect(JSON.parse(outbox.payloadJson)).toMatchObject({ eventType: 'REPORT_STATE_CHANGED', fromState: 'VERIFIED_INTERNAL', toState: 'TRIAGING' });
  });

  it('refuses a mandatory-justification transition without one', async () => {
    const tx = mockTx();
    await expect(recordTransitionSideEffects(tx as never, base)).rejects.toThrow(BadRequestException);
    expect(tx.notificationOutbox.create).not.toHaveBeenCalled();
  });

  it('does not notify guests (no e-mail) or researchers acting on their own report', async () => {
    const guest = mockTx();
    await recordTransitionSideEffects(guest as never, { ...base, fromState: ReportState.TRIAGING, toState: ReportState.ACCEPTED, hunterId: null });
    expect(guest.notificationOutbox.create).not.toHaveBeenCalled();
    const self = mockTx();
    await recordTransitionSideEffects(self as never, { ...base, fromState: ReportState.TRIAGING, toState: ReportState.WITHDRAWN, actorUserId: 'hunter-1' });
    expect(self.notificationOutbox.create).not.toHaveBeenCalled();
  });

  it('locks both rows in id order and refuses a canonical report that is itself a duplicate', async () => {
    const tx = mockTx();
    tx.$queryRaw.mockResolvedValueOnce([{ id: 'a', state: 'TRIAGING' }, { id: 'b', state: 'ACCEPTED' }]);
    await expect(lockDuplicatePair(tx as never, 'org-1', 'b', 'a')).resolves.toBe('a');
    const sql = (tx.$queryRaw.mock.calls[0][0] as string[]).join('?');
    expect(sql).toMatch(/ORDER BY id ASC\s+FOR UPDATE/);

    tx.$queryRaw.mockResolvedValueOnce([{ id: 'a', state: 'DUPLICATE' }, { id: 'b', state: 'TRIAGING' }]);
    await expect(lockDuplicatePair(tx as never, 'org-1', 'b', 'a')).rejects.toThrow(ConflictException);

    tx.$queryRaw.mockResolvedValueOnce([{ id: 'b', state: 'TRIAGING' }]);
    await expect(lockDuplicatePair(tx as never, 'org-1', 'b', 'other-org')).rejects.toThrow(BadRequestException);
  });
});
