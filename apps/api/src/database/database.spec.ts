import { describe, it, expect, vi, afterEach } from 'vitest';
import { HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service.js';
import { AppService } from '../app.service.js';
import { isDatabaseFull } from './quota-errors.js';
import { PrismaExceptionFilter } from './prisma-exception.filter.js';

describe('PrismaService', () => {
  const originalEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it('constructs with development and production logging configs and connects/disconnects', async () => {
    process.env.NODE_ENV = 'development';
    const devService = new PrismaService();
    const connectSpy = vi.spyOn(devService, '$connect').mockResolvedValueOnce(undefined);
    const disconnectSpy = vi.spyOn(devService, '$disconnect').mockResolvedValueOnce(undefined);

    await devService.onModuleInit();
    expect(connectSpy).toHaveBeenCalledOnce();

    await devService.onModuleDestroy();
    expect(disconnectSpy).toHaveBeenCalledOnce();

    process.env.NODE_ENV = 'test';
    const testService = new PrismaService();
    vi.spyOn(testService, '$connect').mockRejectedValueOnce(new Error('conn refused'));
    await expect(testService.onModuleInit()).rejects.toThrow('conn refused');
  });

  it('withTenantContext validates UUID fail-closed and sets transaction-local RLS tenant context', async () => {
    const service = new PrismaService();
    await expect(service.withTenantContext('not-a-uuid', async () => 'x')).rejects.toThrow(/valid UUID/i);

    const txExec = vi.fn().mockResolvedValue(1);
    const txSpy = vi
      .spyOn(service, '$transaction')
      .mockImplementation(async (fn: any) => fn({ $executeRaw: txExec }));

    const result = await service.withTenantContext('11111111-1111-4111-8111-111111111111', async () => 'tenant-ok');
    expect(result).toBe('tenant-ok');
    expect(txSpy).toHaveBeenCalledOnce();
    expect(txExec).toHaveBeenCalledOnce();
  });
});

describe('PrismaExceptionFilter', () => {
  function makeHost() {
    const json = vi.fn();
    const status = vi.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
      }),
    };
    return { host: host as any, status, json };
  }

  it('maps P2002 (with and without target) to 409 Conflict', () => {
    const filter = new PrismaExceptionFilter();
    const { host, status, json } = makeHost();

    const p2002 = new Prisma.PrismaClientKnownRequestError('Unique violation', {
      code: 'P2002',
      clientVersion: '6.19.3',
      meta: { target: ['email'] },
    });
    filter.catch(p2002, host);
    expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ message: 'A record with this email already exists.' }));

    const p2002NoTarget = new Prisma.PrismaClientKnownRequestError('Unique violation', {
      code: 'P2002',
      clientVersion: '6.19.3',
    });
    filter.catch(p2002NoTarget, host);
    expect(json).toHaveBeenLastCalledWith(
      expect.objectContaining({ message: 'A record with this field already exists.' }),
    );
  });

  // Both shapes were taken from a real PostgreSQL 16 through Prisma 6.
  const full = {
    'model call': new Prisma.PrismaClientUnknownRequestError('Error occurred during query execution:\nConnectorError(ConnectorError { user_facing_error: None, kind: QueryError(PostgresError { code: "53100", message: "could not extend file" }) })', { clientVersion: '6.19.3' }),
    'raw query': new Prisma.PrismaClientKnownRequestError('Raw query failed. Code: `53100`.', { code: 'P2010', clientVersion: '6.19.3', meta: { code: '53100' } }),
  };
  it.each(Object.entries(full))('FR-8.4: answers 503 when the database disk is full (%s), and alerts', (_name, error) => {
    const alert = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { host, status, json } = makeHost();
    new PrismaExceptionFilter().catch(error, host);
    expect(status).toHaveBeenCalledWith(503);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ error: 'DATABASE_PHYSICAL_STORAGE_EXHAUSTED', deadline_paused: false, retryable: true }));
    expect(alert.mock.calls[0][0]).toContain('PHYSICAL_DB_STORAGE_CRITICAL');
    alert.mockRestore();
  });

  it('FR-8.4: services pass a full disk on instead of hiding it in a 500', async () => {
    const prisma = { withTenantContext: vi.fn().mockRejectedValue(full['model call']) };
    const service = new AppService(prisma as never, {} as never);
    await expect(service.getDiscussions('r', '11111111-1111-4111-8111-111111111111')).rejects.toBe(full['model call']);
    expect(isDatabaseFull(new Error("throw new Error('53100')"))).toBe(false);
  });

  it('maps P1001/P1002/P1003 and PrismaClientInitializationError to 503 Service Unavailable', () => {
    const filter = new PrismaExceptionFilter();
    for (const code of ['P1001', 'P1002', 'P1003']) {
      const { host, status } = makeHost();
      const err = new Prisma.PrismaClientKnownRequestError('Unavailable', {
        code,
        clientVersion: '6.19.3',
      });
      filter.catch(err, host);
      expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    }

    const { host, status, json } = makeHost();
    const initErr = new Prisma.PrismaClientInitializationError('Init error', '6.19.3');
    filter.catch(initErr, host);
    expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Database server is initializing. Please retry in a moment.' }),
    );
  });

  it('maps unknown PrismaClientKnownRequestError codes to 500 Internal Server Error', () => {
    const filter = new PrismaExceptionFilter();
    const { host, status, json } = makeHost();
    const err = new Prisma.PrismaClientKnownRequestError('Other DB error', {
      code: 'P2025',
      clientVersion: '6.19.3',
    });
    filter.catch(err, host);
    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 500 }));
  });

  it('passes extended interactive transaction timeouts by default and in context helpers', async () => {
    const { PrismaService, INTERACTIVE_TX_OPTIONS } = await import('./prisma.service.js');
    const realService = new PrismaService();
    const clientTxOpts = (realService as any)._engineConfig?.transactionOptions;
    expect(clientTxOpts).toEqual(expect.objectContaining(INTERACTIVE_TX_OPTIONS));

    const service = Object.create(PrismaService.prototype) as InstanceType<typeof PrismaService>;
    const tx = { $executeRaw: vi.fn().mockResolvedValue(1) };
    const txSpy = vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx));
    (service as any).$transaction = txSpy;

    const orgId = '11111111-1111-4111-8111-111111111111';
    const userId = '22222222-2222-4222-8222-222222222222';
    await service.withTenantContext(orgId, async () => 'tenant-ok');
    await service.withUserContext(userId, async () => 'user-ok');

    expect(txSpy).toHaveBeenNthCalledWith(1, expect.any(Function), INTERACTIVE_TX_OPTIONS);
    expect(txSpy).toHaveBeenNthCalledWith(2, expect.any(Function), INTERACTIVE_TX_OPTIONS);
    expect(INTERACTIVE_TX_OPTIONS.timeout).toBeGreaterThanOrEqual(15_000);
    expect(INTERACTIVE_TX_OPTIONS.maxWait).toBeGreaterThanOrEqual(10_000);
  });
});
