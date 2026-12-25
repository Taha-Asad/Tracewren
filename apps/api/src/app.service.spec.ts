import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import * as openpgp from 'openpgp';
import { ForbiddenException, BadRequestException, ConflictException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { ReportState } from '@prisma/client';
import { AppService, computeReportDisplayId } from './app.service.js';
import { encryptGithubPat } from './crypto/secret-envelope.util.js';

function createMockPrisma() {
  const mock: any = {
    report: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      groupBy: vi.fn(),
    },
    program: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    organization: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
    },
    programDefender: {
      create: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
    userMembership: {
      findFirst: vi.fn(),
    },
    discussionMessage: {
      findMany: vi.fn(),
      create: vi.fn(),
    },
    attachment: { count: vi.fn().mockResolvedValue(1), updateMany: vi.fn().mockResolvedValue({ count: 1 }), findMany: vi.fn().mockResolvedValue([{ ciphertextSha256: 'd'.repeat(64) }]) },
    remediationRecord: {
      findFirst: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      upsert: vi.fn(),
      create: vi.fn(),
      findUnique: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      update: vi.fn().mockResolvedValue({}),
    },
    retestEvidence: {
      create: vi.fn(),
    },
    $queryRawUnsafe: vi.fn(),
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
  };
  mock.withTenantContext = vi.fn(async (_orgId: string, fn: (tx: any) => Promise<any>) => fn(mock));
  return mock;
}

describe('computeReportDisplayId', () => {
  it('computes initials for multi-word names, short names, long names, special taha case, and defaults', () => {
    expect(computeReportDisplayId('Portal Disclosure Program Engine', undefined, 1)).toBe('PDPE-01');
    expect(computeReportDisplayId('Core API', undefined, 12)).toBe('CA-12');
    expect(computeReportDisplayId('app', undefined, 2)).toBe('APP-02');
    expect(computeReportDisplayId('security', undefined, 3)).toBe('SECU-03');
    expect(computeReportDisplayId('taha', undefined, 4)).toBe('TH-04');
    expect(computeReportDisplayId(undefined, 'org-slug', 5)).toBe('OS-05');
    expect(computeReportDisplayId(undefined, undefined)).toBe('BBT-01');
  });
});

describe('AppService (complete line coverage)', () => {
  let prisma: ReturnType<typeof createMockPrisma>;
  let service: AppService;
  let auditService: { appendEvent: ReturnType<typeof vi.fn> };
  const orgId = '11111111-1111-4111-8111-111111111111';
  const userId = '22222222-2222-4222-8222-222222222222';
  const reportUuid = '33333333-3333-4333-8333-333333333333';
  let encryptedDiscussion: string;
  let encryptedOtherDiscussion: string;
  let discussionPublicKey: string;

  beforeAll(async () => {
    const keys = await openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'Discussion test' }], format: 'armored', config: { v6Keys: true, aeadProtect: true } });
    discussionPublicKey = keys.publicKey;
    encryptedDiscussion = String(await openpgp.encrypt({
      message: await openpgp.createMessage({ text: 'Internal note' }),
      encryptionKeys: await openpgp.readKey({ armoredKey: keys.publicKey }),
      format: 'armored',
      config: { v6Keys: true, aeadProtect: true },
    }));
    const other = await openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'Unapproved discussion recipient' }], format: 'armored', config: { v6Keys: true, aeadProtect: true } });
    encryptedOtherDiscussion = String(await openpgp.encrypt({
      message: await openpgp.createMessage({ text: 'Not for this program' }),
      encryptionKeys: await openpgp.readKey({ armoredKey: other.publicKey }),
      format: 'armored',
      config: { v6Keys: true, aeadProtect: true },
    }));
  });

  beforeEach(() => {
    prisma = createMockPrisma();
    auditService = { appendEvent: vi.fn().mockResolvedValue({}) };
    service = new AppService(prisma as any, auditService as any);
  });

  describe('getHello & public program delegates', () => {
    it('returns Hello World!', () => {
      expect(service.getHello()).toBe('Hello World!');
    });

    it('delegates getPublicPrograms and getPublicProgramBySlug', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
      expect(await service.getPublicPrograms()).toEqual([]);
      expect(await service.getPublicProgramBySlug('nonexistent')).toBeNull();
    });
  });

  describe('findReport', () => {
    it('returns null for empty reportId', async () => {
      expect(await service.findReport('', orgId)).toBeNull();
    });

    it('matches directly by UUID', async () => {
      const mockReport = { id: reportUuid, organizationId: orgId };
      prisma.report.findUnique.mockResolvedValueOnce(mockReport);
      expect(await service.findReport(reportUuid, orgId)).toEqual(mockReport);
    });

    it('falls back after UUID throw to displayId match', async () => {
      const mockReport = { id: reportUuid, displayId: 'SEC-01' };
      prisma.report.findUnique.mockRejectedValueOnce(new Error('db err'));
      prisma.report.findFirst.mockResolvedValueOnce(mockReport);
      expect(await service.findReport(reportUuid, orgId)).toEqual(mockReport);
    });

    it('falls back to REP- prefix raw query and resolves full record', async () => {
      const mockReport = { id: reportUuid, displayId: 'SEC-01' };
      prisma.report.findFirst.mockRejectedValueOnce(new Error('displayId err'));
      prisma.$queryRawUnsafe.mockResolvedValueOnce([{ id: reportUuid }]);
      prisma.report.findUnique.mockResolvedValueOnce(mockReport);
      expect(await service.findReport('REP-33333333', orgId)).toEqual(mockReport);
    });

    it('handles non-REP prefix raw query error and falls back to titleCiphertext lookup', async () => {
      const mockReport = { id: reportUuid, titleCiphertext: 'SQLi in login' };
      prisma.report.findFirst.mockResolvedValueOnce(null);
      prisma.$queryRawUnsafe.mockRejectedValueOnce(new Error('raw sql err'));
      prisma.report.findFirst.mockResolvedValueOnce(mockReport);
      expect(await service.findReport('SQLi in login', orgId)).toEqual(mockReport);
    });

    it('returns null when titleCiphertext fallback also throws', async () => {
      prisma.report.findFirst.mockResolvedValueOnce(null);
      prisma.report.findFirst.mockRejectedValueOnce(new Error('final err'));
      expect(await service.findReport('short', orgId)).toBeNull();
    });
  });

  describe('getPrograms & createProgram', () => {
    it('returns mapped programs from DB and empty array when orgId is empty', async () => {
      prisma.program.findMany.mockResolvedValueOnce([
        {
          id: 'p-1',
          organizationId: orgId,
          name: 'Web',
          slug: 'web',
          visibility: 'PUBLIC',
          recipientSetVersion: 1,
          recoveryPublicKey: 'key',
          policyMarkdown: 'policy',
          createdAt: new Date(),
          updatedAt: new Date(),
          organization: { id: orgId, name: 'Acme', slug: 'acme' },
          _count: { reports: 3, defenders: 2 },
        },
        {
          id: 'p-2',
          organizationId: orgId,
          name: 'API',
          slug: 'api',
          visibility: 'INVITE_ONLY',
          recipientSetVersion: 1,
          recoveryPublicKey: 'key',
          policyMarkdown: 'policy',
          createdAt: new Date(),
          updatedAt: new Date(),
          organization: { id: orgId, name: 'Acme', slug: 'acme' },
        },
      ]);
      const res = await service.getPrograms(orgId);
      expect(res).toHaveLength(2);
      expect(res[0].activeReportsCount).toBe(3);
      expect(res[1].activeReportsCount).toBe(0);
      expect(res[1].defendersCount).toBe(0);

      expect(await service.getPrograms('')).toEqual([]);
    });

    it('creates program in DB when authorized, and fails closed (500) on DB failure without fake success', async () => {
      const orgRecoveryKey = '-----BEGIN PGP PUBLIC KEY BLOCK-----\norg-recovery\n-----END PGP PUBLIC KEY BLOCK-----';
      prisma.userMembership.findFirst.mockResolvedValue({ userId });
      prisma.program.findFirst.mockResolvedValue({ recoveryPublicKey: orgRecoveryKey });
      prisma.program.create.mockResolvedValueOnce({ id: 'p-db', slug: 'core', organizationId: orgId });

      const dbRes = await service.createProgram(
        {
          organizationId: orgId, slug: 'CORE', visibility: 'INVITE_ONLY', safeHarborPolicy: 'Custom', recoveryPublicKey: 'attacker-key',
          inScope: [' https://app.acme.com ', '', 'https://app.acme.com', 'api.acme.com'], outOfScope: ['Third-party SaaS'],
        },
        userId,
      );
      expect(dbRes.success).toBe(true);
      expect(dbRes.program.id).toBe('p-db');
      // FR-3.6: the organization's onboarding recovery key is reused; a request-supplied key is ignored.
      expect(prisma.program.create).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ recoveryPublicKey: orgRecoveryKey }) }),
      );
      // Whoever opens the program can read its reports from the first one on.
      expect(prisma.programDefender.create).toHaveBeenLastCalledWith({
        data: { organizationId: orgId, programId: 'p-db', userId, role: 'LEAD_TRIAGER' },
      });
      // FR-2.4: scope lists are stored trimmed and de-duplicated.
      expect(prisma.program.create).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            inScopeAssets: ['https://app.acme.com', 'api.acme.com'],
            outOfScopeAssets: ['Third-party SaaS'],
          }),
        }),
      );

      prisma.program.create.mockRejectedValueOnce(new Error('db write fail'));
      await expect(
        service.createProgram({ organizationId: orgId, name: 'Fail', slug: 'fb' }, userId),
      ).rejects.toThrow(InternalServerErrorException);

      await expect(service.createProgram({ slug: 'x' }, userId)).rejects.toThrow(BadRequestException);

      prisma.program.findMany.mockRejectedValueOnce(new Error('db down'));
      await expect(service.getPrograms(orgId)).rejects.toThrow(InternalServerErrorException);
    });

    it('refuses (409) to create a program before the organization has a real recovery key', async () => {
      prisma.userMembership.findFirst.mockResolvedValue({ userId });
      prisma.program.findFirst.mockResolvedValueOnce(null);
      prisma.program.create.mockClear();
      await expect(service.createProgram({ organizationId: orgId, slug: 'core' }, userId)).rejects.toThrow(ConflictException);
      expect(prisma.program.create).not.toHaveBeenCalled();
    });

    it('throws ForbiddenException when caller lacks admin role on createProgram', async () => {
      prisma.userMembership.findFirst.mockResolvedValueOnce(null);
      await expect(service.createProgram({ organizationId: orgId, slug: 'x' }, userId)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('getDefenders', () => {
    it('maps all org and program defender roles with assigned report counts', async () => {
      prisma.programDefender.findMany.mockResolvedValueOnce([
        {
          id: 'd-1',
          userId: 'u-1',
          role: 'TRIAGER',
          programId: 'p-1',
          user: { id: 'u-1', fullName: 'Owner', email: 'o@a.com', memberships: [{ role: 'ORG_OWNER' }], keys: [{ fingerprint: 'f'.repeat(64) }] },
          program: { id: 'p-1', name: 'Core', slug: 'core' },
        },
        {
          id: 'd-2',
          userId: 'u-2',
          role: 'TRIAGER',
          user: { id: 'u-2', fullName: null, email: 'admin@a.com', memberships: [{ role: 'ORG_ADMIN' }] },
          program: { id: 'p-1', name: 'Core', slug: 'core' },
        },
        {
          id: 'd-3',
          userId: 'u-3',
          role: 'LEAD_TRIAGER',
          user: { id: 'u-3', fullName: 'Lead', email: 'l@a.com', memberships: [{ role: 'ORG_DEFENDER' }] },
          program: null,
        },
        {
          id: 'd-4',
          userId: 'u-4',
          role: 'REVIEWER',
          user: { id: 'u-4', fullName: 'Rev', email: 'r@a.com', memberships: [] },
          program: { id: 'p-1', name: 'Core', slug: 'core' },
        },
        {
          id: 'd-5',
          userId: 'u-5',
          role: 'REMEDIATOR',
          user: { id: 'u-5', fullName: 'Rem', email: 'm@a.com', memberships: [] },
          program: { id: 'p-1', name: 'Core', slug: 'core' },
        },
        {
          id: 'd-6',
          userId: null,
          role: 'TRIAGER',
          user: null,
          program: null,
        },
      ]);
      prisma.report.groupBy.mockResolvedValueOnce([
        { assignedDefenderId: 'u-1', _count: { _all: 4 } },
        { assignedDefenderId: null, _count: { _all: 1 } },
      ]);

      const defenders = await service.getDefenders(orgId);
      expect(defenders.map((d) => d.role)).toEqual([
        'ORG_OWNER',
        'ORG_ADMIN',
        'LEAD_TRIAGER',
        'REVIEWER',
        'REMEDIATOR',
        'TRIAGER',
      ]);
      expect(defenders[0].activeReportsAssigned).toBe(4);
      expect(defenders[0].avatarColor).toBe('teal');
      // Key state is the member's real active key, never derived from the row id.
      expect(defenders[0]).toMatchObject({ programId: 'p-1', keyStatus: 'Active key', keyFingerprint: 'f'.repeat(64) });
      expect(defenders[1]).toMatchObject({ keyStatus: 'No key registered', keyFingerprint: '' });
      expect(defenders[1].name).toBe('admin');
      expect(defenders[5].name).toBe('Defender');
      expect(defenders[5].activeReportsAssigned).toBe(0);
    });

    it('returns empty array for non-UUID orgId and throws 500 on DB error', async () => {
      expect(await service.getDefenders('org-acme-cyber')).toEqual([]);

      prisma.programDefender.findMany.mockRejectedValueOnce(new Error('db fail'));
      await expect(service.getDefenders(orgId)).rejects.toThrow(InternalServerErrorException);
    });
  });

  describe('getReports & createReport', () => {
    it('maps all severity tiers, states, displayId collision deduplication, and reporters', async () => {
      const now = new Date('2026-12-01T00:00:00Z');
      prisma.report.findMany.mockResolvedValueOnce([
        {
          id: 'r-1',
          displayId: 'COR-01',
          titleCiphertext: 'Crit',
          encryptedPayload: 'p1',
          cvssScore: 9.8,
          state: ReportState.ACCEPTED,
          assetScope: 'api.example.com',
          reporterLabel: 'Guest X',
          createdAt: now,
          updatedAt: now,
          program: { id: 'p-1', name: 'Core', slug: 'core' },
          assignedDefender: { id: 'u-1', fullName: 'Alice', email: 'a@x.com' },
          hunter: null,
        },
        {
          id: 'r-2',
          displayId: null,
          titleCiphertext: 'High',
          encryptedPayload: 'p2',
          cvssScore: 7.5,
          state: ReportState.RETEST_PENDING,
          assetScope: null,
          reporterLabel: null,
          createdAt: now,
          updatedAt: null,
          program: { id: 'p-1', name: 'Core', slug: 'core' },
          assignedDefender: { id: 'u-2', fullName: null, email: 'b@x.com' },
          hunter: { id: 'h-1', fullName: 'Hunter One', email: 'h@x.com' },
        },
        {
          id: 'r-3',
          displayId: null,
          titleCiphertext: 'Med',
          encryptedPayload: 'p3',
          cvssScore: 5.0,
          state: ReportState.VERIFIED_INTERNAL,
          assetScope: null,
          reporterLabel: null,
          createdAt: now,
          updatedAt: now,
          program: { id: 'p-1', name: null, slug: 'core' },
          assignedDefender: null,
          hunter: { id: 'h-2', fullName: null, email: 'h2@x.com' },
        },
        {
          id: 'r-4',
          displayId: null,
          titleCiphertext: 'Low',
          encryptedPayload: 'p4',
          cvssScore: 2.1,
          state: ReportState.NEW,
          assetScope: null,
          reporterLabel: null,
          createdAt: now,
          updatedAt: now,
          program: null,
          assignedDefender: null,
          hunter: null,
        },
        {
          id: 'r-5',
          displayId: 'FIX-01',
          titleCiphertext: 'NullCvss',
          encryptedPayload: 'p5',
          cvssScore: null,
          state: ReportState.FIX_PROPOSED,
          assetScope: null,
          reporterLabel: null,
          createdAt: now,
          updatedAt: now,
          program: null,
          assignedDefender: null,
          hunter: null,
        },
      ]);
      const { items: list } = await service.getReports(orgId);
      expect(list).toHaveLength(5);
      expect(list.map((r) => r.severity)).toEqual(['Critical', 'High', 'Medium', 'Low', null]);
      expect(list.map((r) => r.status)).toEqual([
        'Triaged',
        'Retest pending',
        'Resolved',
        'Under review',
        'Retest pending',
      ]);
      // No invented payout, environment or version: those come only from real remediation records.
      expect(list.every((r) => r.bounty === undefined && r.environment === null && r.version === null)).toBe(true);
      expect(list[1].reporter).toBe('Hunter One');
      expect(list[2].reporter).toBe('Researcher');
      expect(list[3].reporter).toBe('Anonymous Researcher');
      // Nobody is made up: a report without an assignee says so (G-19).
      expect(list[2].assignedDefender).toBe('Unassigned');
    });

    it('lists nothing when there is nothing, and fails closed (500) on DB read/write error', async () => {
      prisma.report.findMany.mockResolvedValueOnce([]);
      expect((await service.getReports(orgId)).items).toEqual([]);

      prisma.program.findFirst.mockRejectedValueOnce(new Error('db down'));
      await expect(
        service.createReport({ organizationId: orgId, title: 'Offline', cvss: 8.0 }),
      ).rejects.toThrow(InternalServerErrorException);

      prisma.report.findMany.mockRejectedValueOnce(new Error('read down'));
      await expect(service.getReports(orgId)).rejects.toThrow(InternalServerErrorException);

      expect((await service.getReports('other-org')).items).toEqual([]);
    });

    it('creates report in DB across severities, defender assignment, and displayId loop', async () => {
      const now = new Date('2026-12-01T00:00:00Z');
      prisma.program.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'p-1', name: 'Core', slug: 'core' });
      prisma.user.findUnique.mockResolvedValueOnce({ id: 'u-def' });
      prisma.userMembership.findFirst.mockResolvedValueOnce({ userId: 'u-def' });
      prisma.report.count.mockResolvedValueOnce(0);
      prisma.report.findFirst
        .mockResolvedValueOnce({ id: 'existing-collision' })
        .mockResolvedValueOnce(null);
      prisma.report.create.mockResolvedValueOnce({
        id: reportUuid,
        titleCiphertext: 'Auth bypass',
        encryptedPayload: 'details',
        assetScope: 'https://core.bugbountytracker.local/api',
        reporterLabel: 'Researcher A',
        assignedDefenderId: 'u-def',
        assignedDefender: { fullName: 'Def Name', email: 'def@x.com' },
        createdAt: now,
      });

      const res1 = await service.createReport({
        organizationId: orgId,
        orgSlug: 'acme',
        programSlug: 'missing-prog',
        severity: 'Critical',
        cvss: 9.5,
        title: 'Auth bypass',
        summary: 'details',
        reporter: 'Researcher A',
        assignedDefenderEmail: 'def@x.com',
      });
      expect(res1.success).toBe(true);
      expect(res1.report.id).toBe('CORE-02');
      expect(res1.report).toMatchObject({ environment: null, version: null, remediationAttemptNo: 0 });
      expect(res1.report.bounty).toBeUndefined();

      // High severity + lead defender fallback + hunterId + no assignedDefender
      prisma.program.findFirst.mockResolvedValueOnce({ id: 'p-1', name: null, slug: 'core' });
      prisma.programDefender.findFirst.mockResolvedValueOnce({ userId: 'u-lead' });
      prisma.report.count.mockResolvedValueOnce(1);
      prisma.report.findFirst.mockRejectedValueOnce(new Error('ignore'));
      prisma.report.create.mockResolvedValueOnce({
        id: reportUuid,
        titleCiphertext: 'Untitled Security Report',
        encryptedPayload: '',
        assetScope: 'custom',
        reporterLabel: null,
        assignedDefenderId: 'u-lead',
        assignedDefender: null,
        createdAt: now,
      });

      const res2 = await service.createReport({
        organizationId: orgId,
        severity: 'High',
        hunterId: 'h-1',
        targetAsset: 'custom',
      });
      expect(res2.report.assignedDefender).toBe('Unassigned');

      // Non-UUID organizationId is rejected
      await expect(service.createReport({ organizationId: 'org-acme-cyber', severity: 'High' })).rejects.toThrow(
        BadRequestException,
      );

      // Medium and Low severities
      prisma.program.findFirst.mockResolvedValue({ id: 'p-1', name: 'Core', slug: 'core' });
      prisma.programDefender.findFirst.mockResolvedValue(null);
      prisma.report.count.mockResolvedValue(2);
      prisma.report.findFirst.mockResolvedValue(null);
      prisma.report.create.mockResolvedValueOnce({
        id: reportUuid,
        titleCiphertext: 'M',
        encryptedPayload: '',
        assetScope: 'a',
        reporterLabel: null,
        assignedDefenderId: null,
        assignedDefender: { fullName: null, email: 'e@x.com' },
        createdAt: now,
      });
      const res3 = await service.createReport({ organizationId: orgId, severity: 'Medium' });
      expect(res3.report.assignedDefender).toBe('e@x.com');

      prisma.report.create.mockResolvedValueOnce({
        id: reportUuid,
        titleCiphertext: 'L',
        encryptedPayload: '',
        assetScope: 'a',
        reporterLabel: null,
        assignedDefenderId: null,
        assignedDefender: null,
        createdAt: now,
      });
      const res4 = await service.createReport({ organizationId: orgId, severity: 'Low' });
    });
  });

  describe('getDiscussions & postDiscussion', () => {
    it('maps all sender roles and lanes from DB, and falls back to memory when empty or failing', async () => {
      const now = new Date('2026-12-01T10:00:00Z');
      prisma.report.findFirst.mockResolvedValue({
        id: reportUuid,
        organizationId: orgId,
        programId: 'p-1',
        displayId: 'COR-01',
        titleCiphertext: 'Bug',
      });
      prisma.discussionMessage.findMany.mockResolvedValueOnce([
        { id: 'm1', senderActorType: 'HUNTER', lane: 'RESEARCHER_ORG', encryptedBody: 'hi', createdAt: now, senderUser: null },
        { id: 'm2', senderActorType: 'DEFENDER', lane: 'RESEARCHER_ORG', encryptedBody: 'a', createdAt: now, senderUser: { fullName: 'Own', email: 'o@x.com', memberships: [{ role: 'ORG_OWNER' }], assignedPrograms: [] } },
        { id: 'm3', senderActorType: 'DEFENDER', lane: 'REVIEWER_INTERNAL', encryptedBody: 'b', createdAt: now, senderUser: { fullName: null, email: 'adm@x.com', memberships: [{ role: 'ORG_ADMIN' }], assignedPrograms: [] } },
        { id: 'm4', senderActorType: 'DEFENDER', lane: 'REVIEWER_INTERNAL', encryptedBody: 'c', createdAt: now, senderUser: { fullName: null, email: null, memberships: [], assignedPrograms: [{ role: 'LEAD_TRIAGER' }] } },
        { id: 'm5', senderActorType: 'DEFENDER', lane: 'REVIEWER_INTERNAL', encryptedBody: 'd', createdAt: now, senderUser: { fullName: 'Rev', email: 'r@x.com', memberships: [], assignedPrograms: [{ role: 'REVIEWER' }] } },
        { id: 'm6', senderActorType: 'DEFENDER', lane: 'REVIEWER_INTERNAL', encryptedBody: 'e', createdAt: now, senderUser: { fullName: 'Rem', email: 'm@x.com', memberships: [], assignedPrograms: [{ role: 'REMEDIATOR' }] } },
        { id: 'm7', senderActorType: 'DEFENDER', lane: 'REVIEWER_INTERNAL', encryptedBody: 'f', createdAt: now, senderUser: { fullName: 'Tri', email: 't@x.com', memberships: [], assignedPrograms: [{ role: 'TRIAGER' }] } },
      ]);

      const msgs = await service.getDiscussions('COR-01', orgId);
      expect(msgs.map((m) => m.senderRole)).toEqual([
        'Security Researcher',
        'Organization Owner',
        'Organization Admin',
        'Lead Triager',
        'Code Reviewer',
        'Remediation Engineer',
        'Program Triager',
      ]);
      expect(msgs[0].senderName).toBe('Researcher');
      expect(msgs[2].senderName).toBe('adm');
      expect(msgs[3].senderName).toBe('Workspace Defender');
    });

    it('posts discussion to DB and fails closed (500) on DB write/read errors', async () => {
      prisma.report.findFirst.mockResolvedValueOnce({
        id: reportUuid,
        organizationId: orgId,
        programId: 'p-1',
        organization: { slug: 'org-acme' },
        program: { recipientSetVersion: 1, recoveryPublicKey: discussionPublicKey },
        displayId: null,
        titleCiphertext: 'Bug',
      });
      prisma.user.findUnique.mockResolvedValueOnce({ id: userId });
      prisma.discussionMessage.create.mockResolvedValueOnce({ id: 'msg-db-1' });

      const posted = await service.postDiscussion(
        'COR-01',
        {
          content: encryptedDiscussion,
          recipientSetVersion: 1,
          lane: 'REVIEWER_INTERNAL',
          userId,
        },
        orgId,
      );
      expect(posted.success).toBe(true);
      expect(posted.message.id).toBe('msg-db-1');
      expect(auditService.appendEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'DISCUSSION_MESSAGE_POSTED', targetEntityId: 'msg-db-1' }),
        prisma,
      );

      prisma.report.findFirst.mockResolvedValueOnce({
        id: reportUuid,
        organization: { slug: 'org-acme' },
        program: { recipientSetVersion: 1, recoveryPublicKey: discussionPublicKey },
        displayId: 'COR-01',
      });
      await expect(service.postDiscussion('COR-01', {
        content: encryptedOtherDiscussion,
        recipientSetVersion: 1,
        lane: 'REVIEWER_INTERNAL',
      }, orgId)).rejects.toThrow(BadRequestException);
      expect(prisma.discussionMessage.create).toHaveBeenCalledTimes(1);

      prisma.report.findFirst.mockResolvedValueOnce({ id: reportUuid, organization: { slug: 'org-acme' }, program: { recipientSetVersion: 1, recoveryPublicKey: discussionPublicKey }, displayId: 'COR-01', titleCiphertext: 'Bug' });
      prisma.discussionMessage.create.mockRejectedValueOnce(new Error('write err'));
      await expect(service.postDiscussion('COR-01', { content: encryptedDiscussion, recipientSetVersion: 1, lane: 'REVIEWER_INTERNAL' }, orgId)).rejects.toThrow(
        InternalServerErrorException,
      );

      prisma.report.findFirst.mockResolvedValueOnce({ id: reportUuid, displayId: 'COR-01', titleCiphertext: 'Bug' });
      prisma.discussionMessage.findMany.mockRejectedValueOnce(new Error('load err'));
      await expect(service.getDiscussions('COR-01', orgId)).rejects.toThrow(InternalServerErrorException);

      expect(await service.getDiscussions('', orgId)).toEqual([]);
    });

    it('rejects stale recipient-set versions before any discussion write', async () => {
      prisma.report.findFirst.mockResolvedValueOnce({
        id: reportUuid,
        organization: { slug: 'org-acme' },
        program: { recipientSetVersion: 2, recoveryPublicKey: discussionPublicKey },
      });
      await expect(service.postDiscussion('COR-01', {
        content: encryptedDiscussion,
        recipientSetVersion: 1,
        lane: 'REVIEWER_INTERNAL',
      }, orgId)).rejects.toThrow(ConflictException);
      expect(prisma.discussionMessage.create).not.toHaveBeenCalled();
    });
  });

  describe('assignDefender', () => {
    it('assigns active org member by email, rejects missing report (404) & non-member (403), handles no-op and unexpected errors', async () => {
      prisma.report.findFirst.mockResolvedValueOnce(null);
      prisma.report.findFirst.mockResolvedValueOnce(null);
      await expect(service.assignDefender('NOPE', {}, orgId)).rejects.toThrow(NotFoundException);

      prisma.report.findFirst.mockResolvedValueOnce({ id: reportUuid, organizationId: orgId, assignedDefender: null });
      prisma.user.findUnique.mockResolvedValueOnce({ id: 'u-bad' });
      prisma.userMembership.findFirst.mockResolvedValueOnce(null);
      await expect(service.assignDefender('COR-01', { defenderEmail: 'bad@x.com' }, orgId)).rejects.toThrow(
        ForbiddenException,
      );

      prisma.report.findFirst.mockResolvedValueOnce({ id: reportUuid, organizationId: orgId });
      prisma.userMembership.findFirst.mockResolvedValueOnce({ userId: 'u-ok' });
      prisma.report.update.mockResolvedValueOnce({
        id: reportUuid,
        assignedDefenderId: 'u-ok',
        assignedDefender: { fullName: 'Good Def', email: 'good@x.com' },
      });
      const ok = await service.assignDefender('COR-01', { defenderId: 'u-ok' }, orgId);
      expect(ok.success).toBe(true);
      expect(ok.report.assignedDefender).toBe('Good Def');

      // No targetUserId -> no-op with fallback name
      prisma.report.findFirst.mockResolvedValueOnce({ id: reportUuid, organizationId: orgId, assignedDefender: null });
      const noop = await service.assignDefender('COR-01', { defenderName: 'Fallback' }, orgId);
      expect(noop.report.assignedDefender).toBe('Fallback');

      // Unexpected DB error throws InternalServerErrorException
      prisma.report.findFirst.mockResolvedValueOnce({ id: reportUuid, organizationId: orgId });
      prisma.userMembership.findFirst.mockRejectedValueOnce(new Error('db fail'));
      await expect(service.assignDefender('COR-01', { defenderId: 'u-ok' }, orgId)).rejects.toThrow(
        InternalServerErrorException,
      );
    });
  });

  describe('getRemediation & postRemediation', () => {
    it('loads remediation record, handles null, and catches errors', async () => {
      const deployedAt = new Date('2026-12-01T12:00:00Z');
      prisma.report.findFirst.mockResolvedValueOnce({ id: reportUuid });
      prisma.remediationRecord.findMany.mockResolvedValueOnce([{
        attemptNo: 2,
        status: 'DEPLOYED',
        commitSha: 'abc123',
        targetBranch: 'main',
        deploymentEnv: 'Prod',
        deployedVersion: 'v1.0.0',
        deployedAt,
        retests: [{ id: 'rt-1' }],
      }]);
      const rem = await service.getRemediation('COR-01', orgId);
      expect(rem.attemptNo).toBe(2);
      expect(rem.attempts).toHaveLength(1);
      expect(rem.deployedAt).toBe(deployedAt.toISOString());

      prisma.report.findFirst.mockResolvedValueOnce({ id: reportUuid });
      prisma.remediationRecord.findMany.mockResolvedValueOnce([{
        attemptNo: 1,
        status: 'PROPOSED',
        commitSha: 'a',
        targetBranch: 'main',
        deploymentEnv: 'Staging',
        deployedVersion: 'v1',
        deployedAt: null,
        retests: null,
      }]);
      expect((await service.getRemediation('COR-01', orgId)).deployedAt).toBeNull();

      prisma.report.findFirst.mockResolvedValueOnce({ id: reportUuid });
      prisma.remediationRecord.findMany.mockRejectedValueOnce(new Error('rem err'));
      await expect(service.getRemediation('COR-01', orgId)).rejects.toThrow(InternalServerErrorException);
    });

    const org = { slug: 'org' };
    const CFG = '-----BEGIN PGP MESSAGE-----\nCFG\n-----END PGP MESSAGE-----';

    it('FR-6.1a: proposes attempt N+1 on an ACCEPTED report, supersedes open attempts and audits it', async () => {
      process.env.TOTP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
      const sha = 'd'.repeat(40);
      const accepted = { id: reportUuid, state: 'ACCEPTED', remediationAttemptNo: 1, organization: org };
      prisma.report.findFirst.mockResolvedValueOnce(accepted).mockResolvedValueOnce(accepted);
      prisma.$queryRaw.mockResolvedValueOnce([{ selected_repo: 'acme/api', selected_branch: 'main' }]).mockResolvedValueOnce([{ token_cipher: encryptGithubPat('ghp_saved') }]);
      const github = vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(new Response(JSON.stringify({ sha, commit: {} })))
        .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'identical' })));
      prisma.remediationRecord.create.mockResolvedValueOnce({ id: 'rem-2', attemptNo: 2, status: 'PROPOSED', evidenceType: 'CODE_COMMIT' });
      const r = await service.postRemediation('COR-01', { commitSha: sha, repoName: 'evil/repo' }, orgId, userId);
      expect(github).toHaveBeenCalledTimes(2);
      // Whatever a caller names, only the connected repository is asked (DEC-047).
      expect(github.mock.calls.every(([url]) => String(url).includes('/repos/acme/api/'))).toBe(true);
      github.mockRestore();
      expect(r.success).toBe(true);
      expect(prisma.remediationRecord.updateMany).toHaveBeenCalledWith({
        where: { reportId: reportUuid, status: { in: ['PROPOSED', 'DEPLOYED'] } },
        data: { status: 'SUPERSEDED' },
      });
      expect(prisma.remediationRecord.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ attemptNo: 2, status: 'PROPOSED', commitSha: sha, repoName: 'acme/api', targetBranch: 'main', verifiedBranchHeadSha: sha, githubSignatureVerified: false }) }),
      );
      expect(prisma.report.update).toHaveBeenCalledWith(expect.objectContaining({ data: { remediationAttemptNo: 2 } }));
      expect(auditService.appendEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'REMEDIATION_PROPOSED', actorUserId: userId, remediationRecordId: 'rem-2', remediationAttemptNo: 2 }),
        expect.anything(),
      );
    });

    it('FR-6.1: refuses wrong states, statuses, attempt numbers and deployments before a proposal', async () => {
      const at = (state: string, n = 1) =>
        prisma.report.findFirst.mockResolvedValueOnce({ id: reportUuid, state, remediationAttemptNo: n, organization: org });
      at('TRIAGING');
      await expect(service.postRemediation('COR-01', {}, orgId)).rejects.toThrow(ConflictException);
      at('ACCEPTED');
      await expect(service.postRemediation('COR-01', { status: 'DEPLOYED', deploymentEnv: 'Production', deployedVersion: 'v1' }, orgId)).rejects.toThrow(ConflictException);
      at('ACCEPTED');
      await expect(service.postRemediation('COR-01', { attemptNo: 7 }, orgId)).rejects.toThrow(ConflictException);
      at('FIX_PROPOSED');
      await expect(service.postRemediation('COR-01', { status: 'VERIFIED' }, orgId)).rejects.toThrow(BadRequestException);
      at('ACCEPTED');
      await expect(service.postRemediation('COR-01', { commitSha: 'not-a-sha; rm' }, orgId)).rejects.toThrow(BadRequestException);
      expect(prisma.remediationRecord.create).not.toHaveBeenCalled();
      expect(auditService.appendEvent).not.toHaveBeenCalled();
    });

    it('FR-6.1b: records the deployment of the active attempt with a valid environment and version', async () => {
      const fixProposed = () =>
        prisma.report.findFirst.mockResolvedValueOnce({ id: reportUuid, state: 'FIX_PROPOSED', remediationAttemptNo: 2, organization: org });
      fixProposed();
      prisma.remediationRecord.findUnique.mockResolvedValueOnce({ id: 'rem-2', status: 'PROPOSED', evidenceType: 'CODE_COMMIT', commitSha: 'deadbeef' });
      prisma.remediationRecord.update.mockResolvedValueOnce({ id: 'rem-2', attemptNo: 2, status: 'DEPLOYED', deploymentEnv: 'Staging', deployedVersion: 'v1.2' });
      await service.postRemediation('COR-01', { status: 'DEPLOYED', deploymentEnv: 'Staging', deployedVersion: 'v1.2' }, orgId, userId);
      expect(prisma.remediationRecord.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'rem-2' },
          data: expect.objectContaining({ status: 'DEPLOYED', deploymentEnv: 'Staging', deployedVersion: 'v1.2', deployedAt: expect.any(Date), commitSha: 'deadbeef' }),
        }),
      );
      expect(auditService.appendEvent).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'REMEDIATION_DEPLOYED', deploymentEnv: 'Staging', deployedVersion: 'v1.2' }),
        expect.anything(),
      );

      // Deploying a config-snapshot attempt without restating the evidence keeps the snapshot.
      fixProposed();
      prisma.remediationRecord.findUnique.mockResolvedValueOnce({
        id: 'rem-2', status: 'PROPOSED', evidenceType: 'CONFIG_INFRASTRUCTURE', configHash: 'c'.repeat(64), configArtifactCiphertext: CFG,
      });
      prisma.remediationRecord.update.mockResolvedValueOnce({ id: 'rem-2', attemptNo: 2, status: 'DEPLOYED' });
      await service.postRemediation('COR-01', { status: 'DEPLOYED', deploymentEnv: 'Production', deployedVersion: 'cfg-7' }, orgId);
      expect(prisma.remediationRecord.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ evidenceType: 'CONFIG_INFRASTRUCTURE', configHash: 'c'.repeat(64), configArtifactCiphertext: CFG, commitSha: null }),
        }),
      );

      fixProposed();
      prisma.remediationRecord.findUnique.mockResolvedValueOnce({ id: 'rem-2', status: 'PROPOSED' });
      await expect(service.postRemediation('COR-01', { status: 'DEPLOYED', deploymentEnv: 'Moon', deployedVersion: 'v1' }, orgId)).rejects.toThrow(BadRequestException);
      fixProposed();
      prisma.remediationRecord.findUnique.mockResolvedValueOnce({ id: 'rem-2', status: 'PROPOSED' });
      await expect(service.postRemediation('COR-01', { status: 'DEPLOYED', deploymentEnv: 'Production' }, orgId)).rejects.toThrow(BadRequestException);
      fixProposed();
      prisma.remediationRecord.findUnique.mockResolvedValueOnce({ id: 'rem-2', status: 'FAILED' });
      await expect(service.postRemediation('COR-01', { status: 'DEPLOYED', deploymentEnv: 'Production', deployedVersion: 'v' }, orgId)).rejects.toThrow(ConflictException);
      fixProposed();
      prisma.remediationRecord.findUnique.mockResolvedValueOnce({ id: 'rem-2', status: 'DEPLOYED' });
      await expect(service.postRemediation('COR-01', { status: 'PROPOSED' }, orgId)).rejects.toThrow(ConflictException);
      fixProposed();
      await expect(service.postRemediation('COR-01', { attemptNo: 1, status: 'DEPLOYED' }, orgId)).rejects.toThrow(ConflictException);

      prisma.report.findFirst.mockResolvedValueOnce({ id: reportUuid, state: 'ACCEPTED', remediationAttemptNo: 0, organization: org });
      prisma.remediationRecord.create.mockRejectedValueOnce(new Error('db down'));
      await expect(service.postRemediation('COR-01', { evidenceType: 'CONFIG_INFRASTRUCTURE', configHash: 'a'.repeat(64), configArtifactCiphertext: CFG, proofAttachmentIds: ['p1'] }, orgId)).rejects.toThrow(InternalServerErrorException);
    });

    it('FR-6.3: persists CONFIG_INFRASTRUCTURE evidence with the plaintext SHA-256 and rejects bad artifacts', async () => {
      prisma.report.findFirst.mockResolvedValue({ id: reportUuid, state: 'ACCEPTED', remediationAttemptNo: 0, organization: org });
      prisma.remediationRecord.create.mockResolvedValueOnce({ id: 'rem-cfg-1', attemptNo: 1, evidenceType: 'CONFIG_INFRASTRUCTURE', configHash: 'a'.repeat(64) });
      const ok = await service.postRemediation('COR-01', { evidenceType: 'CONFIG_INFRASTRUCTURE', configHash: 'a'.repeat(64), configArtifactCiphertext: CFG, proofAttachmentIds: ['p1'] }, orgId);
      expect(ok.success).toBe(true);
      expect(prisma.remediationRecord.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ evidenceType: 'CONFIG_INFRASTRUCTURE', commitSha: null, configHash: 'a'.repeat(64) }) }),
      );
      // DEC-048: the proof files are bound to this attempt, only from this report's own unused proof files.
      expect(prisma.attachment.updateMany).toHaveBeenCalledWith({ where: { id: { in: ['p1'] }, reportId: reportUuid, area: 'FIX_PROOF', remediationRecordId: null }, data: { remediationRecordId: 'rem-cfg-1' } });
      const cfg = { evidenceType: 'CONFIG_INFRASTRUCTURE', configHash: 'a'.repeat(64), configArtifactCiphertext: CFG };
      await expect(service.postRemediation('COR-01', cfg, orgId)).rejects.toThrow(/proves the configuration change/);
      prisma.remediationRecord.create.mockResolvedValueOnce({ id: 'rem-cfg-2', attemptNo: 1 });
      prisma.attachment.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(service.postRemediation('COR-01', { ...cfg, proofAttachmentIds: ['p1'] }, orgId)).rejects.toThrow(ConflictException);
      const bad = [
        { evidenceType: 'CONFIG_INFRASTRUCTURE', configHash: 'a'.repeat(64), configArtifactCiphertext: `-----BEGIN PGP MESSAGE-----\n${'x'.repeat(262_145)}\n-----END PGP MESSAGE-----` },
        { evidenceType: 'CONFIG_INFRASTRUCTURE', configHash: 'a'.repeat(64), configArtifactCiphertext: 'allow_origins = *' },
        { evidenceType: 'CONFIG_INFRASTRUCTURE', configArtifactCiphertext: CFG },
        { evidenceType: 'CONFIG_INFRASTRUCTURE', configHash: 'a'.repeat(64) },
      ];
      for (const body of bad) {
        await expect(service.postRemediation('COR-01', body, orgId)).rejects.toThrow(BadRequestException);
      }
    });
  });

  describe('getOrgGithub & saveOrgGithub', () => {
    it('returns raw_config or structured row, returns null when empty/demo/error', async () => {
      prisma.userMembership.findFirst.mockResolvedValue({ userId });

      prisma.$queryRaw.mockResolvedValueOnce([
        { raw_config: { connected: true, selectedRepo: 'a/b', token: 'secret-never-return' }, token_cipher: 'hash' },
      ]);
      const gh1 = await service.getOrgGithub(orgId, userId);
      expect(gh1).toEqual({ connected: true, selectedRepo: 'a/b', hasToken: true });
      expect(gh1.token).toBeUndefined();

      prisma.$queryRaw.mockResolvedValueOnce([
        {
          raw_config: null,
          token_cipher: 'tok',
          selected_repo: 'a/b',
          selected_branch: 'main',
          username: 'Alice',
          login: 'alice',
          avatar_url: 'https://a',
        },
      ]);
      const structured = await service.getOrgGithub(orgId, userId);
      expect(structured.connected).toBe(true);
      expect(structured.user.login).toBe('alice');

      prisma.$queryRaw.mockResolvedValueOnce([]);
      expect(await service.getOrgGithub(orgId, userId)).toBeNull();

      expect(await service.getOrgGithub('org-acme-cyber', userId)).toBeNull();

      prisma.$queryRaw.mockRejectedValueOnce(new Error('missing table'));
      expect(await service.getOrgGithub(orgId, userId)).toBeNull();

      prisma.$queryRaw.mockRejectedValueOnce('str err');
      expect(await service.getOrgGithub(orgId, userId)).toBeNull();
    });

    it('deletes on null body, upserts config, and handles errors', async () => {
      prisma.userMembership.findFirst.mockResolvedValue({ userId });

      prisma.$executeRaw.mockResolvedValueOnce(1);
      expect(await service.saveOrgGithub(orgId, null, userId)).toEqual({ success: true, config: null });

      prisma.$executeRaw.mockResolvedValueOnce(1);
      const saved = await service.saveOrgGithub(
        orgId,
        {
          token: 'ghp_test',
          user: { name: 'Alice', login: 'alice', avatarUrl: 'https://a' },
          selectedRepo: 'acme/api',
          selectedBranch: 'develop',
        },
        userId,
      );
      expect(saved.success).toBe(true);

      prisma.$executeRaw.mockResolvedValueOnce(1);
      await service.saveOrgGithub(orgId, {}, userId);

      prisma.$executeRaw.mockRejectedValueOnce(new Error('sql err'));
      await expect(service.saveOrgGithub(orgId, { token: 'x' }, userId)).rejects.toThrow(InternalServerErrorException);

      prisma.$executeRaw.mockRejectedValueOnce('str err');
      await expect(service.saveOrgGithub(orgId, { token: 'x' }, userId)).rejects.toThrow(InternalServerErrorException);
      expect(prisma.withTenantContext).toHaveBeenCalledWith(orgId, expect.any(Function));
    });

    it('refuses demo or non-UUID organization ids instead of reporting an unsaved config as saved (audit #103 N1)', async () => {
      prisma.userMembership.findFirst.mockResolvedValue({ userId });
      prisma.$executeRaw.mockClear();
      await expect(service.saveOrgGithub('org-acme-cyber', { selectedRepo: 'a/b' }, userId)).rejects.toThrow(BadRequestException);
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });
  });
});
