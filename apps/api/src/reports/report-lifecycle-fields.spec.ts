import { describe, expect, it } from 'vitest';
import { reportLifecycleFields } from './report-lifecycle-fields.js';

describe('reportLifecycleFields', () => {
  it('serializes running clocks and marks a real score', () => {
    const due = new Date('2026-12-24T00:00:00.000Z');
    expect(
      reportLifecycleFields({ slaTriageDue: due, infoTimeoutDue: due, cvssVector: 'CVSS:3.1/AV:N', cvssScore: '7.5', capacityDeadlinePaused: true }),
    ).toEqual({
      slaTriageDue: due.toISOString(),
      slaRemediationDue: null,
      infoTimeoutDue: due.toISOString(),
      capacityDeadlinePaused: true,
      cvssVector: 'CVSS:3.1/AV:N',
      cvssScored: true,
      duplicateOfReportId: null,
    });
  });

  it('reports stopped clocks as null and an unscored report as unscored', () => {
    expect(reportLifecycleFields({ cvssScore: null })).toMatchObject({ slaTriageDue: null, cvssScored: false, capacityDeadlinePaused: false });
  });
});
