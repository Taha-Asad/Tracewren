import { describe, it, expect, vi } from 'vitest';
import { InternalServerErrorException } from '@nestjs/common';
import { AuditService } from './audit.service.js';
import { ReportsService } from '../reports/reports.service.js';
import { CvssService } from '../cvss/cvss.service.js';

/**
 * Audit 106 F1/F2: the audit ledger must never run on the root client outside tenant RLS context,
 * and report writes must refuse (before any transaction opens) when the ledger is not wired.
 */
const ORG = '11111111-1111-4111-8111-111111111111';
const REPORT = '22222222-2222-4222-8222-222222222222';

describe('Audit ledger fail-closed wiring', () => {
  it('AuditService refuses to touch the ledger without withTenantContext (no root-client fallback)', async () => {
    const root: any = {
      organizationAuditHead: { findUnique: vi.fn() },
      auditEvent: { findMany: vi.fn(), create: vi.fn() },
    };
    const audit = new AuditService(root);
    await expect(audit.listAuditEvents(ORG, 'user-1')).rejects.toThrow(InternalServerErrorException);
    await expect(audit.verifyOrganizationChain(ORG, 'acme')).rejects.toThrow(InternalServerErrorException);
    expect(root.auditEvent.findMany).not.toHaveBeenCalled();
    expect(root.organizationAuditHead.findUnique).not.toHaveBeenCalled();
  });

  it('ReportsService refuses submit, state transition and CVSS assessment without an audit ledger', async () => {
    const prisma: any = { withTenantContext: vi.fn() };
    const svc = new ReportsService(prisma, new CvssService(prisma));
    const actor = { userId: '33333333-3333-4333-8333-333333333333', role: 'ORG_ADMIN' };

    await expect(
      svc.transitionReportState(REPORT, ORG, 'acme', actor, { toState: 'TRIAGING', expectedStateVersion: 1 } as any),
    ).rejects.toThrow(InternalServerErrorException);
    await expect(
      svc.assessCvss(REPORT, ORG, 'acme', actor.userId, { vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' } as any),
    ).rejects.toThrow(InternalServerErrorException);
    await expect(svc.submitReport({ organizationId: ORG } as any)).rejects.toThrow(InternalServerErrorException);
    expect(prisma.withTenantContext).not.toHaveBeenCalled();
  });
});
