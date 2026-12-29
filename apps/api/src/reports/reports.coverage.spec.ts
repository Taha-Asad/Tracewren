import 'reflect-metadata';
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { OperationalLabel, ReportState, SubmissionSessionStatus } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import * as openpgp from 'openpgp';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';
import { SubmitReportDto } from './dto/submit-report.dto.js';
import { parseOpenPgpV6EncryptedMessage } from '../crypto/openpgp-envelope.helper.js';

// Audit ledger stub: report writes now refuse to run without one (fail-closed requireAudit).
const auditStub: any = { appendEvent: async () => ({}) };


describe('Reports controller, service & DTO full line coverage', () => {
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

  it('covers ReportsController submitReport', async () => {
    const reportsService = {
      submitReport: vi.fn().mockResolvedValue({ success: true }),
    };
    const controller = new ReportsController(reportsService as any);

    await controller.submitReport({} as any);
    expect(reportsService.submitReport).toHaveBeenCalledOnce();
  });

  it('covers ReportsService unscored submit, missing organizationId, and missing report', async () => {
    const prisma = {
      withTenantContext: vi.fn(async (_orgId: string, fn: any) => fn(prisma)),
      submissionSession: {
        findFirst: vi.fn().mockResolvedValue({ id: 'ss-1', status: SubmissionSessionStatus.OPEN, expiresAt: new Date(Date.now() + 60_000) }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      program: {
        findFirst: vi.fn().mockResolvedValueOnce({
          id: 'p-1',
          visibility: 'PUBLIC',
          recipientSetVersion: 1,
          recoveryPublicKey: recoveryPub,
          organization: {
            id: 'org-1',
            name: 'Acme',
            slug: 'acme',
            onboardingCompletedAt: new Date(),
          },
        }),
      },
      report: {
        create: vi.fn().mockResolvedValueOnce({
          id: 'rep-unscored',
          organizationId: 'org-1',
          programId: 'p-1',
          state: ReportState.NEW,
          operationalLabel: OperationalLabel.INJECTION_VULNERABILITY,
          assetScope: 'api.acme.com',
          cvssVector: null,
          cvssScore: null,
          cvssSuggested: null,
          createdAt: new Date(),
        }),
        findFirst: vi.fn().mockResolvedValueOnce(null),
        findMany: vi.fn().mockResolvedValueOnce([{ id: 'rep-1', state: ReportState.NEW }]),
      },
    } as any;
    const cvssService = { calculate: vi.fn() } as any;
    const service = new ReportsService(prisma, cvssService, auditStub);

    const submitted = await service.submitReport({
      organizationId: '11111111-1111-4111-8111-111111111111',
      programId: '22222222-2222-4222-8222-222222222222',
      submissionSessionToken: 'sess-tok-1',
      recipientSetVersion: 1,
      assetScope: 'api.acme.com',
      operationalLabel: OperationalLabel.INJECTION_VULNERABILITY,
      titleCiphertext: encTitle,
      encryptedPayload: encPayload,
      payloadBodySha256: bodySha,
      guestPublicKey: guestPub,
    });
    expect(submitted.success).toBe(true);
    expect(submitted.cvssTelemetry).toBeNull();
    expect(cvssService.calculate).not.toHaveBeenCalled();

    await expect(service.getReportById('rep-1', undefined)).rejects.toThrow(NotFoundException);
    await expect(service.getReportById('rep-missing', 'org-1')).rejects.toThrow(NotFoundException);
  });

  it('validates SubmitReportDto with valid and invalid payloads', async () => {
    const valid = plainToInstance(SubmitReportDto, {
      organizationId: '11111111-1111-4111-8111-111111111111',
      programId: '22222222-2222-4222-8222-222222222222',
      submissionSessionToken: 'sess-tok-1',
      recipientSetVersion: 1,
      assetScope: 'api.example.com',
      operationalLabel: OperationalLabel.REMOTE_CODE_EXECUTION,
      titleCiphertext: 'encrypted-title',
      encryptedPayload: 'encrypted-payload',
      payloadBodySha256: '0123456789abcdef'.repeat(4),
      cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
    });
    expect(await validate(valid)).toHaveLength(0);

    const invalid = plainToInstance(SubmitReportDto, {
      organizationId: 'bad-uuid',
      programId: 'bad-uuid',
      assetScope: 'x',
      operationalLabel: 'NOT_AN_ENUM',
      titleCiphertext: '',
      encryptedPayload: '',
      payloadBodySha256: 'short',
      cvssVector: 'INVALID',
    });
    expect((await validate(invalid)).length).toBeGreaterThan(0);
  });
});
