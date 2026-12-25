import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { UploadReservationStatus } from '@prisma/client';
import { keyPacketFor } from '../../test/setup/key-packet.js';
import { AttachmentsService } from './attachments.service.js';
import { presignR2GetUrl, presignR2PutUrl } from './r2-sigv4.util.js';

describe('FR-3.5b/c R2 SigV4 Presigner & AttachmentsService', () => {
  const orgId = '11111111-1111-4111-8111-111111111111';
  const reportId = '22222222-2222-4222-8222-222222222222';
  const userId = '33333333-3333-4333-8333-333333333333';
  const reservationId = '44444444-4444-4444-8444-444444444444';

  const savedEnv = { ...process.env };
  let prisma: any;
  let auditService: any;
  let service: AttachmentsService;

  beforeEach(() => {
    process.env.R2_BUCKET = 'bbt-encrypted-vault';
    process.env.R2_ACCESS_KEY_ID = 'r2-test-key';
    process.env.R2_SECRET_ACCESS_KEY = 'r2-test-secret';
    process.env.R2_ACCOUNT_ID = 'acct123456';
    delete process.env.R2_ENDPOINT;

    prisma = {
      // Default: the caller holds a REPORT_RECIPIENT binding on the report (required to add attachments).
      report: { findFirst: vi.fn().mockResolvedValue({ id: reportId, hunterId: null, recipients: [{ userId, keyFingerprint: 'f'.repeat(64) }] }) },
      attachment: { count: vi.fn(), create: vi.fn() },
      uploadReservation: { create: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
      $executeRaw: vi.fn().mockResolvedValue(1),
    };
    prisma.withTenantContext = vi.fn(async (_org: string, fn: (tx: any) => Promise<any>) => fn(prisma));
    auditService = { appendEvent: vi.fn().mockResolvedValue({}) };
    service = new AttachmentsService(prisma, auditService);
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it('generates valid AWS SigV4 presigned R2 PUT (binding content-length) & GET URLs and fails closed when env is missing', () => {
    const putUrl = presignR2PutUrl({ objectKey: 'tenants/a/reports/b/file.bin.pgp', exactContentLength: 4096 });
    expect(putUrl).toContain('https://acct123456.r2.cloudflarestorage.com/bbt-encrypted-vault/tenants/a/reports/b/file.bin.pgp');
    expect(putUrl).toContain('X-Amz-Algorithm=AWS4-HMAC-SHA256');
    expect(putUrl).toContain('X-Amz-SignedHeaders=content-length%3Bcontent-type%3Bhost%3Bif-none-match');
    expect(putUrl).toMatch(/X-Amz-Signature=[0-9a-f]{64}$/);

    const getUrl = presignR2GetUrl({ objectKey: 'tenants/a/reports/b/file.bin.pgp' });
    expect(getUrl).toContain('X-Amz-Expires=300');

    delete process.env.R2_SECRET_ACCESS_KEY;
    expect(() => presignR2PutUrl({ objectKey: 'k', exactContentLength: 10 })).toThrow(ServiceUnavailableException);
  });

  it('reserves, commits atomically, rejects double-commit/expired/oversize/readonly, and strips downloadUrl for ORG_READONLY', async () => {
    // ORG_READONLY blocked from reserving
    await expect(
      service.reserveUpload(orgId, reportId, userId, 'ORG_READONLY', {
        exactCiphertextBytes: 1024,
        ciphertextSha256: 'a'.repeat(64),
      }),
    ).rejects.toThrow(ForbiddenException);

    // >25 MiB rejected
    await expect(
      service.reserveUpload(orgId, reportId, userId, 'ORG_OWNER', {
        exactCiphertextBytes: 26_214_401,
        ciphertextSha256: 'a'.repeat(64),
      }),
    ).rejects.toThrow(BadRequestException);

    // Reserve succeeds
    prisma.attachment.count.mockResolvedValueOnce(0);
    prisma.uploadReservation.create.mockResolvedValueOnce({
      id: reservationId,
      r2ObjectKey: `tenants/${orgId}/reports/${reportId}/abc.bin.pgp`,
      expiresAt: new Date(Date.now() + 600_000),
    });

    const reserved = await service.reserveUpload(orgId, reportId, userId, 'ORG_OWNER', {
      exactCiphertextBytes: 2048,
      ciphertextSha256: 'a'.repeat(64),
    });
    expect(reserved.reservationId).toBe(reservationId);
    expect(reserved.uploadUrl).toContain('X-Amz-Signature=');
    expect(reserved.requiredHeaders['Content-Length']).toBe('2048');
    expect(reserved.requiredHeaders['If-None-Match']).toBe('*');

    // Non-PGP encryptedFileKeyPacket rejected (FR-3.5b)
    await expect(
      service.commitAttachment(orgId, reportId, userId, 'ORG_OWNER', {
        reservationId,
        originalFilenameCiphertext: '-----BEGIN PGP MESSAGE-----\nNAME\n-----END PGP MESSAGE-----',
        encryptedFileKeyPacket: 'not-an-openpgp-packet',
      }),
    ).rejects.toThrow(BadRequestException);

    // Commit fails closed when R2 HEAD returns 404 (missing object)
    const validKeyPacket = keyPacketFor('ab'.repeat(32));
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { 'content-length': '2048' } }));

    prisma.uploadReservation.findFirst.mockResolvedValueOnce({
      id: reservationId,
      r2ObjectKey: reserved.r2ObjectKey,
      exactCiphertextBytes: BigInt(2048),
      ciphertextSha256: 'a'.repeat(64),
      status: UploadReservationStatus.RESERVED,
      expiresAt: new Date(Date.now() + 600_000),
    });
    await expect(
      service.commitAttachment(orgId, reportId, userId, 'ORG_OWNER', {
        reservationId,
        originalFilenameCiphertext: '-----BEGIN PGP MESSAGE-----\nNAME\n-----END PGP MESSAGE-----',
        encryptedFileKeyPacket: validKeyPacket,
      }),
    ).rejects.toThrow(ServiceUnavailableException);

    // HEAD 200 omitting Content-Length must fail closed
    prisma.uploadReservation.findFirst.mockResolvedValueOnce({
      id: reservationId,
      r2ObjectKey: reserved.r2ObjectKey,
      exactCiphertextBytes: BigInt(2048),
      ciphertextSha256: 'a'.repeat(64),
      status: UploadReservationStatus.RESERVED,
      expiresAt: new Date(Date.now() + 600_000),
    });
    await expect(
      service.commitAttachment(orgId, reportId, userId, 'ORG_OWNER', {
        reservationId,
        originalFilenameCiphertext: '-----BEGIN PGP MESSAGE-----\nNAME\n-----END PGP MESSAGE-----',
        encryptedFileKeyPacket: validKeyPacket,
      }),
    ).rejects.toThrow(/Content-Length/);

    // Commit succeeds once R2 HEAD confirms 200 OK with exact Content-Length
    prisma.uploadReservation.findFirst.mockResolvedValueOnce({
      id: reservationId,
      r2ObjectKey: reserved.r2ObjectKey,
      exactCiphertextBytes: BigInt(2048),
      ciphertextSha256: 'a'.repeat(64),
      status: UploadReservationStatus.RESERVED,
      expiresAt: new Date(Date.now() + 600_000),
    });
    prisma.uploadReservation.updateMany.mockResolvedValueOnce({ count: 1 });
    prisma.attachment.create.mockResolvedValueOnce({
      id: 'att-1',
      reportId,
      r2ObjectKey: reserved.r2ObjectKey,
      fileBytes: BigInt(2048),
      ciphertextSha256: 'a'.repeat(64),
      createdAt: new Date(),
    });

    const committed = await service.commitAttachment(orgId, reportId, userId, 'ORG_OWNER', {
      reservationId,
      originalFilenameCiphertext: '-----BEGIN PGP MESSAGE-----\nNAME\n-----END PGP MESSAGE-----',
      encryptedFileKeyPacket: validKeyPacket,
    });
    expect(committed.success).toBe(true);
    expect(committed.attachment.fileBytes).toBe(2048);
    fetchSpy.mockRestore();

    // Double commit -> 409
    prisma.uploadReservation.findFirst.mockResolvedValueOnce({
      id: reservationId,
      status: UploadReservationStatus.BOUND,
      expiresAt: new Date(Date.now() + 600_000),
    });
    await expect(
      service.commitAttachment(orgId, reportId, userId, 'ORG_OWNER', {
        reservationId,
        originalFilenameCiphertext: 'x',
        encryptedFileKeyPacket: validKeyPacket,
      }),
    ).rejects.toThrow(ConflictException);

    // List attachments: unbound ORG_OWNER/ORG_ADMIN get 403 (FR-1.2b); bound recipient and submitter get presigned downloadUrl; ORG_READONLY gets null
    const mockReportUnbound = {
      id: reportId,
      hunterId: null,
      recipients: [],
      attachments: [
        {
          id: 'att-1',
          reportId,
          r2ObjectKey: reserved.r2ObjectKey,
          fileBytes: BigInt(2048),
          ciphertextSha256: 'a'.repeat(64),
          originalFilenameCiphertext: 'enc-name',
          encryptedFileKeyPacket: 'pkesk',
          createdAt: new Date(),
        },
      ],
    };
    for (const role of ['ORG_OWNER', 'ORG_ADMIN']) {
      prisma.report.findFirst.mockResolvedValueOnce({ ...mockReportUnbound, recipients: [] });
      await expect(service.listAttachments(orgId, reportId, userId, role)).rejects.toThrow(ForbiddenException);
    }

    const mockReportBound = { ...mockReportUnbound, recipients: [{ userId, keyFingerprint: 'f'.repeat(64) }] };
    prisma.report.findFirst.mockResolvedValueOnce(mockReportBound);
    const ownerList = await service.listAttachments(orgId, reportId, userId, 'ORG_OWNER');
    expect(ownerList[0].downloadUrl).toContain('X-Amz-Signature=');

    prisma.report.findFirst.mockResolvedValueOnce(mockReportUnbound);
    const readonlyList = await service.listAttachments(orgId, reportId, userId, 'ORG_READONLY');
    expect(readonlyList[0].downloadUrl).toBeNull();
    expect(readonlyList[0].originalFilenameCiphertext).toBeNull();

    // The submitting researcher is allowed without a binding.
    prisma.report.findFirst.mockResolvedValueOnce({ ...mockReportUnbound, hunterId: userId, recipients: [] });
    expect((await service.listAttachments(orgId, reportId, userId, 'ORG_DEFENDER'))[0].downloadUrl).toContain('X-Amz-Signature=');
  });

  it('FR-8.4: charges cluster then tenant R2 bytes before reserving, and refuses with the SRS codes when either is full', async () => {
    const orgId = '11111111-1111-4111-8111-111111111111';
    const reportId = '22222222-2222-4222-8222-222222222222';
    const dto = { exactCiphertextBytes: 4096, ciphertextSha256: 'a'.repeat(64) } as any;
    prisma.attachment.count.mockResolvedValue(0);
    prisma.uploadReservation.create.mockResolvedValue({ id: 'r1', r2ObjectKey: 'k', expiresAt: new Date() });

    await service.reserveUpload(orgId, reportId, userId, 'ORG_ADMIN', dto);
    const [clusterSql, tenantSql] = prisma.$executeRaw.mock.calls.map((c: any[]) => (c[0] as string[]).join('?'));
    expect(clusterSql).toContain('cluster_storage_state');
    expect(tenantSql).toContain('storage_quota_bytes');

    prisma.$executeRaw.mockReset();
    prisma.uploadReservation.create.mockClear();
    prisma.$executeRaw.mockResolvedValueOnce(0);
    await expect(service.reserveUpload(orgId, reportId, userId, 'ORG_ADMIN', dto)).rejects.toMatchObject({
      status: 413,
      errorCode: 'CLUSTER_R2_CAPACITY_EXCEEDED',
    });
    prisma.$executeRaw.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    await expect(service.reserveUpload(orgId, reportId, userId, 'ORG_ADMIN', dto)).rejects.toMatchObject({
      status: 413,
      errorCode: 'TENANT_R2_QUOTA_EXCEEDED',
    });
    expect(prisma.uploadReservation.create).not.toHaveBeenCalled();
  });

  it('audit #118 F1: only the submitter or a recipient of the report may reserve or commit, whatever their org role', async () => {
    const dto = { exactCiphertextBytes: 2048, ciphertextSha256: 'a'.repeat(64) } as any;
    const commitDto = {
      reservationId,
      originalFilenameCiphertext: '-----BEGIN PGP MESSAGE-----\nx\n-----END PGP MESSAGE-----',
      encryptedFileKeyPacket: keyPacketFor('ab'.repeat(32)),
    } as any;
    const unbound = { id: reportId, hunterId: 'someone-else', recipients: [] };

    for (const role of ['ORG_OWNER', 'ORG_ADMIN', 'ORG_DEFENDER']) {
      prisma.report.findFirst.mockResolvedValueOnce(unbound);
      await expect(service.reserveUpload(orgId, reportId, userId, role, dto)).rejects.toThrow(ForbiddenException);
      prisma.report.findFirst.mockResolvedValueOnce(unbound);
      await expect(service.commitAttachment(orgId, reportId, userId, role, commitDto)).rejects.toThrow(ForbiddenException);
    }
    // Refused before any quota is charged or any reservation is read or written.
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
    expect(prisma.uploadReservation.create).not.toHaveBeenCalled();
    expect(prisma.uploadReservation.findFirst).not.toHaveBeenCalled();
    // Someone else's binding does not count for the caller.
    prisma.report.findFirst.mockResolvedValueOnce({ ...unbound, recipients: [{ userId: 'someone-on-the-team', keyFingerprint: 'e'.repeat(64) }] });
    await expect(service.reserveUpload(orgId, reportId, userId, 'ORG_OWNER', dto)).rejects.toThrow(ForbiddenException);
    prisma.report.findFirst.mockResolvedValueOnce({ ...unbound, recipients: [{ userId: 'someone-on-the-team' }], attachments: [] });
    await expect(service.listAttachments(orgId, reportId, userId, 'ORG_OWNER')).rejects.toThrow(ForbiddenException);

    // Another tenant's report id is simply not found.
    prisma.report.findFirst.mockResolvedValueOnce(null);
    await expect(service.reserveUpload(orgId, reportId, userId, 'ORG_OWNER', dto)).rejects.toThrow(/not found/);

    // The submitting researcher and a bound defender are allowed.
    prisma.attachment.count.mockResolvedValue(0);
    prisma.uploadReservation.create.mockResolvedValue({ id: reservationId, r2ObjectKey: 'k', expiresAt: new Date(Date.now() + 600_000) });
    prisma.report.findFirst.mockResolvedValueOnce({ id: reportId, hunterId: userId, recipients: [] });
    await expect(service.reserveUpload(orgId, reportId, userId, 'ORG_DEFENDER', dto)).resolves.toMatchObject({ reservationId });
    prisma.report.findFirst.mockResolvedValueOnce({ id: reportId, hunterId: null, recipients: [{ userId, keyFingerprint: 'f'.repeat(64) }] });
    await expect(service.reserveUpload(orgId, reportId, userId, 'ORG_DEFENDER', dto)).resolves.toMatchObject({ reservationId });
  });

  it('DEC-048: team files are hidden from whoever sent the report, by every route, and older files stay visible', async () => {
    const file = (id: string, area: string | null) => ({ id, reportId, area, remediationRecordId: area === 'FIX_PROOF' ? 'rem-1' : null, r2ObjectKey: id, fileBytes: 1n, ciphertextSha256: 'a', originalFilenameCiphertext: 'n', encryptedFileKeyPacket: 'k', createdAt: new Date() });
    const report = { id: reportId, hunterId: 'hunter', guestActorId: null, recipients: [{ userId }], attachments: [file('old', null), file('mine', 'RESEARCHER'), file('sent', 'TEAM_SHARED'), file('note', 'TEAM_ONLY'), file('proof', 'FIX_PROOF'), file('later', 'SOMETHING_NEW')] };
    prisma.report.findFirst.mockResolvedValue(report);
    const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id);
    expect(ids(await service.listAttachments(orgId, reportId, userId, 'ORG_DEFENDER'))).toEqual(['old', 'mine', 'sent', 'note', 'proof', 'later']);
    const theirs = await service.listAttachments(orgId, reportId, null, undefined, { type: 'HUNTER', userId: 'hunter' });
    expect(ids(theirs)).toEqual(['old', 'mine', 'sent']);
    expect(JSON.stringify(theirs)).not.toMatch(/remediationRecordId|TEAM_ONLY|FIX_PROOF/);
    // The same person through the team's own address, with and without the read-only role
    expect(ids(await service.listAttachments(orgId, reportId, 'hunter', 'ORG_DEFENDER'))).toEqual(['old', 'mine', 'sent']);
    expect(ids(await service.listAttachments(orgId, reportId, 'hunter', 'ORG_READONLY'))).toEqual(['old', 'mine', 'sent']);
  });

  it('DEC-048: the area is fixed when the slot is reserved; a researcher cannot choose one', async () => {
    const dto = { exactCiphertextBytes: 8, ciphertextSha256: 'a'.repeat(64) };
    prisma.attachment.count.mockResolvedValue(0);
    prisma.uploadReservation.create.mockResolvedValue({ id: reservationId, r2ObjectKey: 'k', expiresAt: new Date() });
    const areaOf = () => prisma.uploadReservation.create.mock.calls.at(-1)[0].data.area;
    await service.reserveUpload(orgId, reportId, userId, 'ORG_DEFENDER', { ...dto, area: 'FIX_PROOF' });
    expect(areaOf()).toBe('FIX_PROOF');
    await service.reserveUpload(orgId, reportId, userId, 'ORG_DEFENDER', dto);
    expect(areaOf()).toBe('TEAM_SHARED');
    prisma.report.findFirst.mockResolvedValue({ id: reportId, hunterId: 'hunter', recipients: [] });
    await service.reserveUpload(orgId, reportId, null, undefined, { ...dto, area: 'TEAM_ONLY' }, { type: 'HUNTER', userId: 'hunter' });
    expect(areaOf()).toBe('RESEARCHER');
    expect(prisma.attachment.count).toHaveBeenLastCalledWith({ where: { reportId, OR: [{ area: null }, { area: 'RESEARCHER' }] } });
    // The team cannot confirm a slot the researcher reserved.
    prisma.report.findFirst.mockResolvedValue({ id: reportId, hunterId: null, recipients: [{ userId, keyFingerprint: 'f'.repeat(64) }] });
    prisma.uploadReservation.findFirst.mockResolvedValue({ id: reservationId, area: 'RESEARCHER', status: UploadReservationStatus.RESERVED, expiresAt: new Date(Date.now() + 60_000) });
    await expect(service.commitAttachment(orgId, reportId, userId, 'ORG_DEFENDER', { reservationId, originalFilenameCiphertext: 'x', encryptedFileKeyPacket: keyPacketFor('ab'.repeat(32)) })).rejects.toThrow(ForbiddenException);
  });
});
