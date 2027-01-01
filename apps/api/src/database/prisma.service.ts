import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { flushLiveSignals } from '../live/live-events.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Interactive transaction budget tuned for managed remote PostgreSQL (e.g. Neon cold-wake / WAN RTT),
 * preventing Prisma's 5 s default from expiring mid-request on multi-query RLS transactions.
 */
export const INTERACTIVE_TX_OPTIONS = { maxWait: 10_000, timeout: 15_000 } as const;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    super({
      transactionOptions: { ...INTERACTIVE_TX_OPTIONS },
      log:
        process.env.NODE_ENV === 'development'
          ? [
              { emit: 'event', level: 'query' },
              { emit: 'stdout', level: 'info' },
              { emit: 'stdout', level: 'warn' },
              { emit: 'stdout', level: 'error' },
            ]
          : [{ emit: 'stdout', level: 'error' }],
    });
  }

  /**
   * Executes a callback inside an interactive PostgreSQL transaction with transaction-local
   * RLS tenant context (`SET LOCAL app.current_tenant_id = :orgId`, PgBouncer transaction-mode safe).
   */
  async withTenantContext<T>(
    organizationId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const cleanOrgId = typeof organizationId === 'string' ? organizationId.trim() : '';
    if (!UUID_REGEX.test(cleanOrgId)) {
      throw new Error('withTenantContext requires a valid UUID organizationId.');
    }

    let committed: Prisma.TransactionClient | null = null;
    const result = await this.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_catalog.set_config('app.current_tenant_id', ${cleanOrgId}, true)`;
      const value = await fn(tx);
      committed = tx;
      return value;
    }, INTERACTIVE_TX_OPTIONS);
    // Browsers are told to refresh only after the change is really there.
    if (committed) flushLiveSignals(committed);
    return result;
  }

  /**
   * Executes a callback in a transaction with transaction-local `app.current_user_id`, the
   * signed-in user's own-row scope for `user_memberships` under FORCE RLS (lets the session
   * guard resolve which tenants a user belongs to before any tenant context exists).
   */
  async withUserContext<T>(userId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
    if (!UUID_REGEX.test(cleanUserId)) {
      throw new Error('withUserContext requires a valid UUID userId.');
    }
    return this.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_catalog.set_config('app.current_user_id', ${cleanUserId}, true)`;
      return fn(tx);
    }, INTERACTIVE_TX_OPTIONS);
  }

  async onModuleInit() {
    try {
      await this.$connect();
      this.logger.log('Prisma client connected successfully to Neon PostgreSQL database.');
    } catch (err) {
      // Start anyway: Prisma connects again at the next query, and until then visitors get a 503 (PrismaExceptionFilter).
      // Stopping here would turn a short database outage into an API that cannot start.
      this.logger.error(`PostgreSQL does not answer yet: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
    this.logger.log('Prisma client disconnected gracefully.');
  }
}
