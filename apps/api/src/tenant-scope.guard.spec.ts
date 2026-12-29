import { ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { TenantScopeGuard } from './tenant-scope.guard.js';

function context(request: any) {
  return {
    getHandler: () => function handler() {},
    getClass: () => class Controller {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as any;
}

describe('TenantScopeGuard', () => {
  const reflector = { getAllAndOverride: () => false } as any;

  it('rejects a cross-tenant organization even when the caller supplies its ID', async () => {
    const prisma = { organization: { findUnique: vi.fn() } } as any;
    const guard = new TenantScopeGuard(prisma, reflector);
    const req = { user: { id: 'user-1', memberships: [] }, method: 'GET', route: { path: '/v1/reports' }, query: { orgId: 'org-other' }, body: {}, headers: {} };
    await expect(guard.canActivate(context(req))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a report whose organization is not an active member tenant', async () => {
    const prisma = { report: { findFirst: vi.fn().mockResolvedValue({ organizationId: 'org-victim' }) } } as any;
    const guard = new TenantScopeGuard(prisma, reflector);
    const req = { user: { id: 'user-1', memberships: [{ organizationId: 'org-attacker', status: 'ACTIVE', role: 'ORG_OWNER' }] }, method: 'GET', baseUrl: '/v1', route: { path: '/reports/:id/discussions' }, params: { id: 'REP-01' }, query: {}, body: {}, headers: {} };
    await expect(guard.canActivate(context(req))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects non-admin members from creating programs', async () => {
    const prisma = { organization: { findUnique: vi.fn().mockResolvedValue({ id: 'org-1' }) } } as any;
    const guard = new TenantScopeGuard(prisma, reflector);
    const req = { user: { id: 'user-1', memberships: [{ organizationId: 'org-1', status: 'ACTIVE', role: 'ORG_DEFENDER' }] }, method: 'POST', route: { path: '/v1/programs' }, params: {}, query: {}, body: { organizationId: 'org-1' }, headers: {} };
    await expect(guard.canActivate(context(req))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('enforces admin-only checks when Nest global /api prefix is present on route path', async () => {
    const prisma = { organization: { findUnique: vi.fn().mockResolvedValue({ id: 'org-1' }) } } as any;
    const guard = new TenantScopeGuard(prisma, reflector);
    const programReq = { user: { id: 'user-1', memberships: [{ organizationId: 'org-1', status: 'ACTIVE', role: 'ORG_DEFENDER' }] }, method: 'POST', route: { path: '/api/v1/programs' }, params: {}, query: {}, body: { organizationId: 'org-1' }, headers: {} };
    const inviteReq = { user: { id: 'user-1', memberships: [{ organizationId: 'org-1', status: 'ACTIVE', role: 'ORG_DEFENDER' }] }, method: 'POST', route: { path: '/api/v1/invitations/send' }, params: {}, query: {}, body: { organizationId: 'org-1' }, headers: {} };
    await expect(guard.canActivate(context(programReq))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard.canActivate(context(inviteReq))).rejects.toBeInstanceOf(ForbiddenException);
  });
});
