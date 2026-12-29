import { describe, it, expect } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import { QuotaExceededException, quotaCodeFromError } from './quota-errors.js';

describe('FR-8.4 quota error mapping', () => {
  it('reads only the trigger-prefixed code, never a code quoted in a Prisma source excerpt', () => {
    const prismaMessage =
      'Invalid `tx.uploadReservation.create()` invocation:\n' +
      "  throw new QuotaExceededException('TENANT_R2_QUOTA_EXCEEDED');\n" +
      'Error occurred during query execution: ERROR: BBT_QUOTA:NEW_REPORT_INTAKE_QUOTA_EXCEEDED';
    expect(quotaCodeFromError(new Error(prismaMessage))).toBe('NEW_REPORT_INTAKE_QUOTA_EXCEEDED');
    expect(quotaCodeFromError(new Error("throw new QuotaExceededException('TENANT_R2_QUOTA_EXCEEDED')"))).toBeNull();
    expect(quotaCodeFromError(new Error('BBT_QUOTA:NOT_A_CODE'))).toBeNull();
    expect(quotaCodeFromError(undefined)).toBeNull();
  });

  it('maps codes to the SRS statuses', () => {
    expect(new QuotaExceededException('TENANT_SECURITY_RESERVE_EXHAUSTED').getStatus()).toBe(HttpStatus.INSUFFICIENT_STORAGE);
    expect(new QuotaExceededException('SECURITY_RESERVE_PRIORITY0_ONLY').getStatus()).toBe(HttpStatus.PAYLOAD_TOO_LARGE);
    expect(new QuotaExceededException('CLUSTER_R2_CAPACITY_EXCEEDED').getResponse()).toMatchObject({ error_code: 'CLUSTER_R2_CAPACITY_EXCEEDED' });
  });
});
