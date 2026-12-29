import { describe, it, expect, vi } from 'vitest';
import { UnauthorizedException } from '@nestjs/common';
import { HunterReportsController } from './hunter-reports.controller.js';
import { extractSessionToken } from '../auth/guards/session-auth.guard.js';

describe('HunterReportsController (FR-1.3 / FR-8.2c)', () => {
  it('binds caller identity via withUserContext + raw session token (Bearer or cookie) and maps rows', async () => {
    const createdAt = new Date('2026-12-21T10:00:00.000Z');
    const updatedAt = new Date('2026-12-21T11:00:00.000Z');
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: 'rep-1',
          display_id: 'ACME-01',
          organization_id: 'org-1',
          program_id: 'prog-1',
          program_slug: 'acme-web',
          program_name: 'Acme Web',
          state: 'TRIAGING',
          state_version: 2,
          operational_label: 'XSS',
          cvss_score: '7.4',
          title_ciphertext: '-----BEGIN PGP MESSAGE-----\nTITLE\n-----END PGP MESSAGE-----',
          encrypted_payload: '-----BEGIN PGP MESSAGE-----\nBODY\n-----END PGP MESSAGE-----',
          created_at: createdAt,
          updated_at: updatedAt,
        },
      ]),
    };
    const prisma = {
      withUserContext: vi.fn(async (_userId: string, fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    };

    const controller = new HunterReportsController(prisma as any);
    const userId = '11111111-1111-4111-8111-111111111111';

    const fromBearer = await controller.listMyReports(userId, {
      headers: { authorization: 'Bearer raw-session-token-abc' },
    } as any);
    expect(prisma.withUserContext).toHaveBeenCalledWith(userId, expect.any(Function));
    expect(fromBearer).toHaveLength(1);
    expect(fromBearer[0].cvssScore).toBe(7.4);

    const fromCookie = await controller.listMyReports(userId, {
      headers: {},
      cookies: { other: '1', caulvyn_session: 'raw-cookie-token-xyz' },
    } as any);
    expect(fromCookie).toHaveLength(1);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(tx.$queryRaw.mock.calls[0][1]).toBe('raw-session-token-abc');
    expect(tx.$queryRaw.mock.calls[1][1]).toBe('raw-cookie-token-xyz');
  });

  // Audit #147 F3: the token proven in-database must be the one SessionAuthGuard authenticated.
  function setup() {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([]) };
    const prisma = {
      withUserContext: vi.fn(async (_userId: string, fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    };
    return { tx, controller: new HunterReportsController(prisma as any) };
  }

  it('passes the Bearer token, not a different cookie token, when both are present (guard precedence)', async () => {
    const { tx, controller } = setup();
    const req = {
      headers: { authorization: 'Bearer token-of-user-a' },
      cookies: { caulvyn_session: 'stale-token-of-user-b' },
    };
    expect(extractSessionToken(req)).toBe('token-of-user-a');

    await controller.listMyReports('11111111-1111-4111-8111-111111111111', req as any);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw.mock.calls[0][1]).toBe('token-of-user-a');
  });

  it('accepts a lowercase bearer scheme, as SessionAuthGuard does, instead of throwing 401', async () => {
    const { tx, controller } = setup();
    const req = { headers: { authorization: 'bearer   lowercase-scheme-token' } };
    expect(extractSessionToken(req)).toBe('lowercase-scheme-token');

    await expect(controller.listMyReports('11111111-1111-4111-8111-111111111111', req as any)).resolves.toEqual([]);
    expect(tx.$queryRaw.mock.calls[0][1]).toBe('lowercase-scheme-token');
  });

  it('rejects requests without a raw session token', async () => {
    const prisma = { withUserContext: vi.fn() };
    const controller = new HunterReportsController(prisma as any);
    await expect(controller.listMyReports('11111111-1111-4111-8111-111111111111', { headers: {} } as any)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prisma.withUserContext).not.toHaveBeenCalled();
  });
});
