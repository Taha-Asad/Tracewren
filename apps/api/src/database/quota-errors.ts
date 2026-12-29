import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * FR-8.4 / SRS Section 2.6 logical quota codes raised by `trg_enforce_tenant_db_quota` (SQLSTATE P0001)
 * or by R2 reservation accounting, with the HTTP status each maps to.
 */
export const QUOTA_ERROR_STATUS = {
  NEW_REPORT_INTAKE_QUOTA_EXCEEDED: HttpStatus.PAYLOAD_TOO_LARGE,
  TENANT_INTAKE_QUOTA_EXCEEDED: HttpStatus.PAYLOAD_TOO_LARGE,
  SECURITY_RESERVE_PRIORITY0_ONLY: HttpStatus.PAYLOAD_TOO_LARGE,
  TENANT_SECURITY_RESERVE_EXHAUSTED: HttpStatus.INSUFFICIENT_STORAGE,
  TENANT_R2_QUOTA_EXCEEDED: HttpStatus.PAYLOAD_TOO_LARGE,
  CLUSTER_R2_CAPACITY_EXCEEDED: HttpStatus.PAYLOAD_TOO_LARGE,
  TENANT_QUOTA_ACCOUNTING_UNAVAILABLE: HttpStatus.SERVICE_UNAVAILABLE,
} as const;

export type QuotaErrorCode = keyof typeof QUOTA_ERROR_STATUS;

/** Plain-language explanation shown to the person whose write was refused. */
export const QUOTA_ERROR_MESSAGE: Record<QuotaErrorCode, string> = {
  NEW_REPORT_INTAKE_QUOTA_EXCEEDED:
    'This organization is not accepting new reports or attachments right now because its storage is nearly full. Replies on existing reports still work.',
  TENANT_INTAKE_QUOTA_EXCEEDED: "This organization's report storage is full, so this could not be saved.",
  SECURITY_RESERVE_PRIORITY0_ONLY:
    "This organization's security storage is nearly full. Only revocations, closures and researcher replies are accepted until space is freed.",
  TENANT_SECURITY_RESERVE_EXHAUSTED:
    "This organization's security storage is full, so the workspace is read-only. The owner can grant emergency space in Settings.",
  TENANT_R2_QUOTA_EXCEEDED: 'This organization has used its 1 GiB of attachment storage.',
  CLUSTER_R2_CAPACITY_EXCEEDED: 'Attachment storage for the service is full. Please try again later.',
  TENANT_QUOTA_ACCOUNTING_UNAVAILABLE: 'Storage accounting is unavailable, so the change was not saved. Please retry.',
};

// The trigger prefixes its message so a code that merely appears in a Prisma error's source excerpt
// (Prisma quotes the calling code) is never mistaken for the database's verdict.
const QUOTA_CODE_PATTERN = new RegExp(`BBT_QUOTA:(${Object.keys(QUOTA_ERROR_STATUS).join('|')})\\b`);

/** Returns the quota code raised by trg_enforce_tenant_db_quota in a database error message, if any. */
export function quotaCodeFromError(error: unknown): QuotaErrorCode | null {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const match = QUOTA_CODE_PATTERN.exec(message);
  return match ? (match[1] as QuotaErrorCode) : null;
}

/** FR-8.4 step 3: PostgreSQL itself ran out of disk (SQLSTATE 53100), so nothing was written, a deadline pause included. */
export const DATABASE_FULL = {
  statusCode: HttpStatus.SERVICE_UNAVAILABLE,
  error: 'DATABASE_PHYSICAL_STORAGE_EXHAUSTED',
  error_code: 'DATABASE_PHYSICAL_STORAGE_EXHAUSTED',
  message: 'The database is out of space, so nothing was saved. Please try again later.',
  deadline_paused: false,
  retryable: true,
} as const;

/** Prisma gives the code in `meta` for raw queries, and only in the message for model calls. */
export function isDatabaseFull(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (error as { meta?: { code?: unknown } }).meta?.code === '53100' || /PostgresError \{ code: "53100"/.test(error.message);
}

/** Storage refusals have their own answer in PrismaExceptionFilter, so services must pass them on unchanged. */
export const isStorageRefusal = (error: unknown): boolean => quotaCodeFromError(error) !== null || isDatabaseFull(error);

export class QuotaExceededException extends HttpException {
  constructor(readonly errorCode: QuotaErrorCode, message?: string) {
    super(
      {
        statusCode: QUOTA_ERROR_STATUS[errorCode],
        error: errorCode,
        error_code: errorCode,
        message: message ?? QUOTA_ERROR_MESSAGE[errorCode],
      },
      QUOTA_ERROR_STATUS[errorCode],
    );
  }
}

/**
 * Marks the current transaction as a Priority-0 security write (SRS Section 2.6 allowlist: revocations and
 * offboarding, guest token rotation, researcher clarification replies, terminal closures and RETEST_FAILED
 * loopbacks, and their audit rows), which may use the final 300 KiB of the tenant's security reserve.
 */
export async function markQuotaPriority0(tx: { $executeRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<number> }): Promise<void> {
  await tx.$executeRaw`SELECT pg_catalog.set_config('app.quota_priority0', 'ON', true)`;
}
