import 'reflect-metadata';
import { describe, expect, it, vi } from 'vitest';
import { GUARDS_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { ReportsController } from './reports.controller.js';
import { ReportsV1Controller } from './reports-v1.controller.js';

const handlers = (c: { prototype: object }) =>
  Object.getOwnPropertyNames(c.prototype).filter((n) => n !== 'constructor').map((n) => (c.prototype as Record<string, object>)[n]);

describe('report routes', () => {
  it('v1 routes all check the session and the organization', () => {
    for (const h of handlers(ReportsV1Controller)) expect(Reflect.getMetadata(GUARDS_METADATA, h), Reflect.getMetadata(PATH_METADATA, h)).toEqual([SessionAuthGuard, TenantScopeGuard]);
  });

  it('reports are read only through v1', () => {
    expect(handlers(ReportsController).map((h) => Reflect.getMetadata(PATH_METADATA, h)).sort()).toEqual([':id/cvss', ':id/state', 'submission-sessions', 'submit']);
  });

  it('FR-4.4: v1 scores a report with the caller\'s organization and role', async () => {
    const service = { assessCvss: vi.fn().mockResolvedValue({ baseScore: 9.8 }) };
    const dto = { vector: 'v' };
    await new ReportsV1Controller(service as never).assessCvss('rep', 'org', 'acme', 'user', { activeMembership: { role: 'DEFENDER' } } as never, dto as never);
    expect(service.assessCvss).toHaveBeenCalledWith('rep', 'org', 'acme', 'user', dto, 'DEFENDER');
  });
});
