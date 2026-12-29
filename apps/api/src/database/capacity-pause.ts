import { HttpException, HttpStatus } from '@nestjs/common';
import { QUOTA_ERROR_STATUS, quotaCodeFromError, type QuotaErrorCode } from './quota-errors.js';

/** Deadline-bearing states whose clock a quota rejection must stop (SRS Section 2.6, FR-7.2, FR-7.5). */
export const CAPACITY_PAUSABLE_STATES = new Set(['NEED_MORE_INFO', 'RETEST_PENDING']);

type RawTx = { $executeRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<number> };

export type ResearcherResponseOutcome<T> = { paused: false; value: T } | { paused: true; code: QuotaErrorCode };

/**
 * Runs a researcher's response on an active report inside a savepoint of the caller's transaction, which
 * already holds the organizations -> reports locks. If a logical quota rejects the write while the report
 * waits on the researcher, the savepoint is rolled back (keeping the locks) and only the pause metadata is
 * written under the CAPACITY_DEADLINE_PAUSE exemption, so the caller can COMMIT the pause and then answer
 * 413/507 with deadline_paused: true. This is the SRS fn_process_researcher_response_or_pause
 * subtransaction, issued from the client-owned outer transaction.
 * Any other error, or a report not waiting on the researcher, propagates and rolls the transaction back.
 */
export async function runResearcherResponseOrPause<T>(
  tx: RawTx,
  scope: { organizationId: string; reportId: string; reportState: string },
  write: () => Promise<T>,
): Promise<ResearcherResponseOutcome<T>> {
  if (!CAPACITY_PAUSABLE_STATES.has(scope.reportState)) {
    return { paused: false, value: await write() };
  }
  await tx.$executeRaw`SAVEPOINT bbt_researcher_response`;
  try {
    const value = await write();
    await tx.$executeRaw`RELEASE SAVEPOINT bbt_researcher_response`;
    return { paused: false, value };
  } catch (err) {
    const code = quotaCodeFromError(err);
    if (!code || code === 'TENANT_QUOTA_ACCOUNTING_UNAVAILABLE') throw err;
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT bbt_researcher_response`;
    await tx.$executeRaw`SELECT pg_catalog.set_config('app.quota_exempt_reason', 'CAPACITY_DEADLINE_PAUSE', true)`;
    const paused = await tx.$executeRaw`
      UPDATE bbt_core.reports
         SET capacity_deadline_paused = true, capacity_paused_at = COALESCE(capacity_paused_at, now()), updated_at = now()
       WHERE id = ${scope.reportId}::uuid AND organization_id = ${scope.organizationId}::uuid`;
    await tx.$executeRaw`SELECT pg_catalog.set_config('app.quota_exempt_reason', '', true)`;
    if (paused !== 1) throw err;
    return { paused: true, code };
  }
}

/** The response after the pause has committed: the quota status, with deadline_paused: true. */
export class CapacityDeadlinePausedException extends HttpException {
  constructor(readonly errorCode: QuotaErrorCode) {
    const status = QUOTA_ERROR_STATUS[errorCode] ?? HttpStatus.INSUFFICIENT_STORAGE;
    super(
      {
        statusCode: status,
        error: errorCode,
        error_code: errorCode,
        outcome: 'PAUSED_QUOTA',
        deadline_paused: true,
        message: 'Storage is full, so your response was not saved. The report deadline is paused until space is freed; please retry later.',
      },
      status,
    );
  }
}
