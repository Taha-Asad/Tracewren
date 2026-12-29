import 'reflect-metadata';
import { describe, it, expect, vi } from 'vitest';
import { QuotaController } from './quota.controller.js';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator.js';

describe('QuotaController', () => {
  it('marks /v1/health as @Public() and @SkipThrottle() so uptime probes are never rate-limited', async () => {
    const isPublic = Reflect.getMetadata(IS_PUBLIC_KEY, QuotaController.prototype.health);
    const skipThrottle = Reflect.getMetadata('THROTTLER:SKIPdefault', QuotaController.prototype.health);
    expect(isPublic).toBe(true);
    expect(skipThrottle).toBe(true);

    const quota = { getPhysicalDatabaseBytes: vi.fn().mockResolvedValue(1024n) };
    const controller = new QuotaController(quota as any);
    const res = await controller.health();
    expect(res).toEqual({
      status: 'ok',
      database: { physicalBytes: '1024', warning: null },
    });
  });
});
