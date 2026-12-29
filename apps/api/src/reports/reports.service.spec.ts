import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { ReportsService } from './reports.service.js';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { OperationalLabel, Prisma, SubmissionSessionStatus } from '@prisma/client';
import * as openpgp from 'openpgp';
import { parseOpenPgpV6EncryptedMessage } from '../crypto/openpgp-envelope.helper.js';

// Audit ledger stub: report writes now refuse to run without one (fail-closed requireAudit).
const auditStub: any = { appendEvent: async () => ({}) };


describe('ReportsService (End-to-End Vertical Slice)', () => {
  let service: ReportsService;
  let mockPrisma: any;
  let mockCvssService: any;
  let recoveryPub: string;
  let guestPub: string;
  let encTitle: string;
  let encPayload: string;
  let bodySha: string;

  beforeAll(async () => {
    const cfg: openpgp.PartialConfig = { v6Keys: true, aeadProtect: true };
    const [rec, gst] = await Promise.all([
      openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'Rec', email: 'rec@acme.com' }], format: 'armored', config: cfg }),
      openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'Guest', email: 'g@acme.com' }], format: 'armored', config: cfg }),
    ]);
    recoveryPub = rec.publicKey;
    guestPub = gst.publicKey;
    const keys = await Promise.all([openpgp.readKey({ armoredKey: recoveryPub }), openpgp.readKey({ armoredKey: guestPub })]);
    encTitle = String(await openpgp.encrypt({ message: await openpgp.createMessage({ text: 'title' }), encryptionKeys: keys, format: 'armored', config: cfg }));
    encPayload = String(await openpgp.encrypt({ message: await openpgp.createMessage({ text: 'body' }), encryptionKeys: keys, format: 'armored', config: cfg }));
    bodySha = parseOpenPgpV6EncryptedMessage(encPayload).seipdv2BodySha256;
  });

  beforeEach(() => {
    mockPrisma = {
      withTenantContext: vi.fn(async (_orgId: string, fn: any) => fn(mockPrisma)),
      submissionSession: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'ss-1',
          sessionToken: 'sess-tok-1',
          status: SubmissionSessionStatus.OPEN,
          expiresAt: new Date(Date.now() + 60_000),
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      program: {
        findFirst: vi.fn(),
      },
      report: {
        create: vi.fn(),
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
    };

    mockCvssService = {
      calculate: vi.fn(),
    };

    service = new ReportsService(mockPrisma, mockCvssService, auditStub);
  });

  const validOrgId = 'a0000000-0000-0000-0000-000000000001';
  const validProgId = 'b0000000-0000-0000-0000-000000000002';

  const makeValidDto = (overrides: Record<string, unknown> = {}) => ({
    organizationId: validOrgId,
    programId: validProgId,
    submissionSessionToken: 'sess-tok-1',
    recipientSetVersion: 1,
    assetScope: 'https://api.acme.com',
    operationalLabel: OperationalLabel.REMOTE_CODE_EXECUTION,
    titleCiphertext: encTitle,
    encryptedPayload: encPayload,
    payloadBodySha256: bodySha,
    guestPublicKey: guestPub,
    ...overrides,
  });

  it('successfully executes vertical slice: validates tenancy, evaluates CVSS 3.1, and persists report', async () => {
    mockPrisma.program.findFirst.mockResolvedValue({
      id: validProgId,
      organizationId: validOrgId,
      visibility: 'PUBLIC',
      recipientSetVersion: 1,
      recoveryPublicKey: recoveryPub,
      name: 'Public Bug Bounty Program',
      organization: {
        id: validOrgId,
        onboardingCompletedAt: new Date('2026-12-01T00:00:00.000Z'),
        name: 'Acme Corp',
        slug: 'acme',
      },
    });

    mockCvssService.calculate.mockReturnValue({
      vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H',
      baseScore: 10.0,
      severity: 'CRITICAL',
      impactSubScore: 6.0,
      exploitabilitySubScore: 3.9,
      scopeChanged: true,
      suggestedBountyRange: { min: 7500, max: 10000, currency: 'USD' },
      slaResolutionHours: 24,
    });

    mockPrisma.report.create.mockImplementation(({ data }: any) => ({
      id: 'c0000000-0000-0000-0000-000000000003',
      ...data,
      createdAt: new Date(),
    }));

    const result = await service.submitReport(
      makeValidDto({ cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H' }) as any,
    );

    expect(result.success).toBe(true);
    expect(result.report.cvssScore).toEqual(new Prisma.Decimal(10.0));
    expect(result.cvssTelemetry.severity).toBe('CRITICAL');
    expect(result.cvssTelemetry.slaResolutionHours).toBe(24);
    expect(result.organization.slug).toBe('acme');
    expect(mockPrisma.report.create).toHaveBeenCalledOnce();
    // FR-5.4: a CVSS 10.0 report gets the Critical 48-hour triage target at submission.
    const triageDue = mockPrisma.report.create.mock.calls[0][0].data.slaTriageDue as Date;
    expect(Math.abs(triageDue.getTime() - (Date.now() + 48 * 3_600_000))).toBeLessThan(5_000);
  });

  it('rejects report submission when bounty program does not belong to organization', async () => {
    mockPrisma.program.findFirst.mockResolvedValue(null);

    await expect(service.submitReport(makeValidDto() as any)).rejects.toThrowError(NotFoundException);
    expect(mockPrisma.program.findFirst.mock.calls.at(-1)?.[0].where).toMatchObject({ visibility: 'PUBLIC' });
    expect(mockPrisma.report.create).not.toHaveBeenCalled();
  });

  it('rejects report submission when CVSS vector is malformed', async () => {
    mockCvssService.calculate.mockImplementation(() => {
      throw new Error('Invalid vector string');
    });

    await expect(
      service.submitReport(makeValidDto({ cvssVector: 'CVSS:3.1/MALFORMED' }) as any),
    ).rejects.toThrowError(BadRequestException);

    expect(mockPrisma.report.create).not.toHaveBeenCalled();
  });

  it('retrieves an existing report by id', async () => {
    mockPrisma.report.findFirst.mockResolvedValue({
      id: 'c0000000-0000-0000-0000-000000000003',
      state: 'NEW',
      cvssScore: new Prisma.Decimal(9.8),
    });

    const report = await service.getReportById(
      'c0000000-0000-0000-0000-000000000003',
      validOrgId,
    );
    expect(report.id).toBe('c0000000-0000-0000-0000-000000000003');
    expect(mockPrisma.report.findFirst).toHaveBeenCalledWith({
      where: { id: 'c0000000-0000-0000-0000-000000000003', organizationId: validOrgId },
      select: expect.objectContaining({ id: true, state: true, operationalLabel: true }),
    });
    expect(mockPrisma.report.findFirst.mock.calls[0][0].select).not.toHaveProperty('encryptedPayload');
  });

  it('rejects intake for invite-only programs', async () => {
    // The rule lives in the query, so this stand-in honours it: a guest may only match PUBLIC programs.
    mockPrisma.program.findFirst.mockImplementation(async ({ where }: any) => where.visibility === 'PUBLIC' ? null : ({
      id: validProgId,
      organizationId: validOrgId,
      visibility: 'INVITE_ONLY',
      recipientSetVersion: 1,
      recoveryPublicKey: recoveryPub,
      organization: {
        id: validOrgId,
        onboardingCompletedAt: new Date('2026-12-01T00:00:00.000Z'),
        name: 'Acme',
        slug: 'acme',
      },
    }));

    await expect(service.submitReport(makeValidDto() as any)).rejects.toThrowError(NotFoundException);
    expect(mockPrisma.report.create).not.toHaveBeenCalled();
  });

  it('rejects intake when the organization has not completed activation onboarding', async () => {
    mockPrisma.program.findFirst.mockResolvedValue({
      id: validProgId,
      organizationId: validOrgId,
      visibility: 'PUBLIC',
      recipientSetVersion: 1,
      recoveryPublicKey: recoveryPub,
      organization: {
        id: validOrgId,
        onboardingCompletedAt: null,
        name: 'Acme',
        slug: 'acme',
      },
    });

    await expect(service.submitReport(makeValidDto() as any)).rejects.toThrowError(NotFoundException);
    expect(mockPrisma.report.create).not.toHaveBeenCalled();
  });

  it('executes submitReport program lookup and report creation inside withTenantContext for RLS', async () => {
    // Record whether each query runs while the tenant context callback is active, so this test
    // fails if the program lookup or report insert ever moves outside withTenantContext.
    let insideTenant = false;
    const calledInside: Record<string, boolean[]> = { programFindFirst: [], reportCreate: [] };
    const withTenantSpy = vi.fn(async (_orgId: string, fn: any) => {
      insideTenant = true;
      try {
        return await fn(mockPrisma);
      } finally {
        insideTenant = false;
      }
    });
    mockPrisma.withTenantContext = withTenantSpy;
    mockPrisma.program.findFirst.mockResolvedValue({
      id: validProgId,
      organizationId: validOrgId,
      visibility: 'PUBLIC',
      recipientSetVersion: 1,
      recoveryPublicKey: recoveryPub,
      organization: { id: validOrgId, onboardingCompletedAt: new Date(), name: 'Acme', slug: 'acme' },
    });
    mockPrisma.report.create.mockResolvedValue({
      id: 'rep-rls-1',
      organizationId: validOrgId,
      programId: validProgId,
      state: 'NEW',
      operationalLabel: OperationalLabel.REMOTE_CODE_EXECUTION,
      assetScope: 'https://api.acme.com',
      cvssVector: null,
      cvssScore: null,
      cvssSuggested: null,
      createdAt: new Date(),
    });

    const origFind = mockPrisma.program.findFirst;
    const origCreate = mockPrisma.report.create;
    mockPrisma.program.findFirst = vi.fn((...a: any[]) => (calledInside.programFindFirst.push(insideTenant), origFind(...a)));
    mockPrisma.report.create = vi.fn((...a: any[]) => (calledInside.reportCreate.push(insideTenant), origCreate(...a)));
    const res = await service.submitReport(makeValidDto() as any);

    expect(res.success).toBe(true);
    expect(withTenantSpy).toHaveBeenCalledWith(validOrgId, expect.any(Function));
    expect(calledInside.programFindFirst.length).toBeGreaterThan(0);
    expect(calledInside.reportCreate).toEqual([true]);
    expect(calledInside.programFindFirst.every(Boolean)).toBe(true);
  });
});
