import { describe, it, expect, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { TenantScopeGuard } from './tenant-scope.guard.js';

function makeContext(req: Record<string, unknown>) {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => req }),
  } as any;
}

describe('TenantScopeGuard (full branch & P0 security coverage)', () => {
  const orgAUuid = '11111111-1111-4111-8111-111111111111';
  const orgBUuid = '22222222-2222-4222-8222-222222222222';
  const reportUuid = '33333333-3333-4333-8333-333333333333';
  const defenderUuid = '44444444-4444-4444-8444-444444444444';

  it('allows @Public() routes immediately and rejects missing user or conflicting org IDs', async () => {
    const prisma = {} as any;
    const publicGuard = new TenantScopeGuard(prisma, { getAllAndOverride: () => true } as any);
    expect(await publicGuard.canActivate(makeContext({}))).toBe(true);

    const guard = new TenantScopeGuard(prisma, { getAllAndOverride: () => false } as any);
    await expect(guard.canActivate(makeContext({}))).rejects.toThrow(ForbiddenException);

    await expect(
      guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [] },
          route: { path: '/v1/programs' },
          query: { orgId: orgAUuid },
          headers: { 'x-organization-id': orgBUuid },
        }),
      ),
    ).rejects.toThrow('Conflicting organization scope identifiers are forbidden.');
  });

  it('handles report routes (missing id, missing report, cross-tenant header mismatch, UUID lookup, happy path)', async () => {
    const prisma: any = {
      report: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ organizationId: orgAUuid })
          .mockResolvedValueOnce({ organizationId: orgAUuid }),
      },
      organization: {
        findUnique: vi.fn().mockResolvedValue({ id: orgAUuid, slug: 'acme' }),
      },
    };
    prisma.withTenantContext = vi.fn(async (_orgId: string, fn: (tx: any) => Promise<any>) => fn(prisma));
    const guard = new TenantScopeGuard(prisma, { getAllAndOverride: () => false } as any);

    await expect(
      guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role: 'ORG_OWNER' }] },
          route: { path: '/v1/reports/:id/cvss' },
          method: 'PATCH',
          params: {},
          headers: {},
        }),
      ),
    ).rejects.toThrow('Report is outside the active organization.');

    await expect(
      guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role: 'ORG_OWNER' }] },
          baseUrl: '/api/',
          route: { path: '/v1/reports/:id/cvss' },
          method: 'PATCH',
          params: { id: reportUuid },
          headers: {},
        }),
      ),
    ).rejects.toThrow('Report is outside the active organization.');

    await expect(
      guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role: 'ORG_OWNER' }] },
          route: { path: '/v1/reports/:id/cvss' },
          params: { id: 'COR-01' },
          headers: { 'x-organization-id': orgBUuid },
        }),
      ),
    ).rejects.toThrow('Cross-tenant report access is forbidden.');

    const req: Record<string, any> = {
      user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role: 'ORG_OWNER' }] },
      baseUrl: '/api',
      route: { path: '/api/v1/reports/:id/cvss' },
      params: { id: reportUuid },
      headers: {},
    };
    expect(await guard.canActivate(makeContext(req))).toBe(true);
    expect(req.organization).toEqual({ id: orgAUuid, slug: 'acme' });
    expect(req.activeMembership.organizationId).toBe(orgAUuid);
  });

  it('handles defender routes (non-UUID rejected, missing, cross-tenant, non-admin DELETE blocked, admin DELETE allowed)', async () => {
    const prisma: any = {
      programDefender: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ organizationId: orgAUuid })
          .mockResolvedValueOnce({ organizationId: orgAUuid })
          .mockResolvedValueOnce({ organizationId: orgAUuid }),
      },
      organization: {
        findUnique: vi.fn().mockResolvedValue({ id: orgAUuid }),
      },
    };
    prisma.withTenantContext = vi.fn(async (_orgId: string, fn: (tx: any) => Promise<any>) => fn(prisma));
    const guard = new TenantScopeGuard(prisma, { getAllAndOverride: () => false } as any);

    await expect(
      guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role: 'ORG_OWNER' }] },
          route: { path: '/v1/defenders/:id' },
          method: 'DELETE',
          params: { id: 'not-a-uuid' },
          headers: {},
        }),
      ),
    ).rejects.toThrow('Defender is outside the active organization.');

    await expect(
      guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role: 'ORG_OWNER' }] },
          route: { path: '/v1/defenders/:id' },
          method: 'DELETE',
          params: { id: defenderUuid },
          headers: {},
        }),
      ),
    ).rejects.toThrow('Defender is outside the active organization.');

    await expect(
      guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role: 'ORG_OWNER' }] },
          route: { path: '/v1/defenders/:id' },
          method: 'DELETE',
          params: { id: defenderUuid },
          headers: { 'x-organization-id': orgBUuid },
        }),
      ),
    ).rejects.toThrow('Cross-tenant defender access is forbidden.');

    await expect(
      guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role: 'ORG_DEFENDER' }] },
          route: { path: '/v1/defenders/:id' },
          method: 'DELETE',
          params: { id: defenderUuid },
          headers: {},
        }),
      ),
    ).rejects.toThrow('Organization owner or administrator role is required.');

    expect(
      await guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role: 'ORG_ADMIN' }] },
          route: { path: '/v1/defenders/:id' },
          method: 'DELETE',
          params: { id: defenderUuid },
          headers: {},
        }),
      ),
    ).toBe(true);
  });

  it('blocks ORG_READONLY writes, blocks non-admin GET/POST github, resolves header slug, and checks missing org record', async () => {
    const prisma: any = {
      organization: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({ id: orgAUuid, slug: 'acme' }) // req.organization
          .mockResolvedValueOnce({ id: orgAUuid }) // defender reads the connection
          .mockResolvedValueOnce({ id: orgAUuid }) // defender lists commits
          .mockResolvedValueOnce({ id: orgAUuid }) // defender checks a commit
          .mockResolvedValueOnce({ id: orgAUuid }) // github POST allowed
          .mockResolvedValueOnce(null), // missing org record check
      },
    };
    prisma.withTenantContext = vi.fn(async (_orgId: string, fn: (tx: any) => Promise<any>) => fn(prisma));
    const guard = new TenantScopeGuard(prisma, { getAllAndOverride: () => false } as any);

    // Slug in x-organization-id header resolved from hydrated active membership (RLS-safe)
    expect(
      await guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role: 'ORG_READONLY', organization: { slug: 'acme' } }] },
          route: { path: '/v1/programs' },
          method: 'GET',
          headers: { 'x-organization-id': 'acme' },
        }),
      ),
    ).toBe(true);

    // ORG_READONLY blocked on write
    await expect(
      guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role: 'ORG_READONLY' }] },
          route: { path: '/v1/reports' },
          method: 'POST',
          headers: { 'x-organization-id': orgAUuid },
        }),
      ),
    ).rejects.toThrow('Read-only organization members cannot perform write operations.');

    // G-08: defenders read the connection, list commits and check one; read-only members see none of it,
    // and only owners and admins change it (FR-6.4).
    const github = (role: string, method: string, path = '/v1/organizations/:id/github') =>
      guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role, organization: { slug: 'acme' } }] },
          route: { path },
          method,
          params: { id: orgAUuid },
          headers: {},
        }),
      );
    const denied = 'Organization owner or administrator role is required.';
    expect(await github('ORG_DEFENDER', 'GET')).toBe(true);
    expect(await github('ORG_DEFENDER', 'GET', '/v1/organizations/:id/github/commits')).toBe(true);
    expect(await github('ORG_DEFENDER', 'POST', '/v1/organizations/:id/github/verify-commit')).toBe(true);
    await expect(github('ORG_DEFENDER', 'POST')).rejects.toThrow(denied);
    await expect(github('ORG_DEFENDER', 'DELETE')).rejects.toThrow(denied);
    await expect(github('ORG_READONLY', 'GET')).rejects.toThrow(denied);
    await expect(github('ORG_READONLY', 'GET', '/v1/organizations/:id/github/commits')).rejects.toThrow(denied);

    // Unknown orgSlug rejected
    await expect(
      guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [] },
          route: { path: '/v1/programs' },
          method: 'GET',
          body: { orgSlug: 'unknown-slug' },
          headers: {},
        }),
      ),
    ).rejects.toThrow('An active organization context is required.');

    // ORG_OWNER allowed on github POST
    expect(
      await guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role: 'ORG_OWNER' }] },
          route: { path: '/v1/organizations/:id/github' },
          method: 'POST',
          params: { id: orgAUuid },
          headers: {},
        }),
      ),
    ).toBe(true);

    // Missing org record in DB rejected
    await expect(
      guard.canActivate(
        makeContext({
          user: { id: 'u-1', memberships: [{ organizationId: orgAUuid, status: 'ACTIVE', role: 'ORG_OWNER' }] },
          route: { path: '/v1/programs' },
          method: 'GET',
          headers: { 'x-organization-id': orgAUuid },
        }),
      ),
    ).rejects.toThrow('Active organization record not found.');
  });
});
