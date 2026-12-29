import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { MAX_BANNER_BYTES, bannerType, readBanner } from './banner-image.js';
import { ProgramBannerService } from './program-banner.service.js';

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 1)]);
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(40, 1)]);
const caller = { userId: 'u-1', organizationId: 'org-1', organizationSlug: 'acme', role: 'ORG_OWNER' };

function service(over: Record<string, unknown> = {}) {
  const tx = {
    program: { findFirst: vi.fn().mockResolvedValue({ id: 'p-1' }) },
    programBanner: { upsert: vi.fn(), deleteMany: vi.fn().mockResolvedValue({ count: 1 }), findFirst: vi.fn().mockResolvedValue(null) },
    ...over,
  };
  const audit = { appendEvent: vi.fn() };
  const prisma = { withTenantContext: vi.fn((_org: string, fn: (t: unknown) => unknown) => fn(tx)), $queryRaw: vi.fn().mockResolvedValue([]) };
  return { tx, audit, prisma, banners: new ProgramBannerService(prisma as never, audit as never) };
}

describe('Program banner (DEC-049)', () => {
  it('knows a picture by its bytes and refuses everything else', async () => {
    expect(bannerType(jpeg)).toBe('image/jpeg');
    expect(bannerType(webp)).toBe('image/webp');
    for (const bad of ['', '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>', '<html>', '\x89PNG\r\n\x1a\n', 'RIFFxxxxWAVEfmt ']) {
      expect(bannerType(Buffer.from(bad, 'latin1'))).toBeNull();
      await expect(readBanner(Readable.from([Buffer.from(bad, 'latin1')]))).rejects.toMatchObject({ status: 415 });
    }
  });

  it('stops reading once the picture is too large', async () => {
    let parts = 0;
    const body = Readable.from((function* () { for (; parts < 100; parts++) yield Buffer.concat([jpeg, Buffer.alloc(100 * 1024)]); })());
    await expect(readBanner(body)).rejects.toMatchObject({ status: 413 });
    expect(parts).toBeLessThan(40);
    const most = Buffer.concat([jpeg, Buffer.alloc(MAX_BANNER_BYTES - jpeg.length)]);
    expect((await readBanner(Readable.from([most]))).bytes).toHaveLength(MAX_BANNER_BYTES);
  });

  it('is changed by owners and administrators only, on their own program, and is recorded', async () => {
    const { banners, tx, audit } = service();
    for (const role of ['ORG_DEFENDER', 'ORG_READONLY', undefined]) {
      await expect(banners.change({ ...caller, role }, 'p-1', { bytes: jpeg, type: 'image/jpeg' })).rejects.toMatchObject({ status: 403 });
    }
    expect(tx.programBanner.upsert).not.toHaveBeenCalled();
    const set = await banners.change(caller, 'p-1', { bytes: jpeg, type: 'image/jpeg' });
    expect(set.bannerVersion).toMatch(/^[0-9a-f]{16}$/);
    expect(await banners.change(caller, 'p-1', null)).toEqual({ success: true, bannerVersion: null });
    expect(audit.appendEvent.mock.calls.map(([e]) => e.action)).toEqual(['PROGRAM_BANNER_SET', 'PROGRAM_BANNER_REMOVED']);
    const other = service({ program: { findFirst: vi.fn().mockResolvedValue(null) } });
    await expect(other.banners.change(caller, 'p-2', null)).rejects.toMatchObject({ status: 404 });
  });

  it('says so when there is no banner', async () => {
    const { banners } = service();
    await expect(banners.readPublic('acme')).rejects.toMatchObject({ status: 404 });
    await expect(banners.read('org-1', 'p-1')).rejects.toMatchObject({ status: 404 });
  });
});
