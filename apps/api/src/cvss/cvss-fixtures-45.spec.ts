import { describe, it, expect } from 'vitest';
import {
  calculateCvss31,
  parseCvssVector,
  roundup,
  type AttackVector,
  type AttackComplexity,
  type PrivilegesRequired,
  type UserInteraction,
  type Scope,
  type ImpactMetric,
  type SeverityRating,
} from './cvss.engine.js';

/**
 * Complete 45-vector FIRST.org & NIST NVD fixture suite from requirements/CVSS_TEST_FIXTURES.md,
 * plus exhaustive 2,592-combination base-metric invariant verification (SRS NFR-08 / TC-CVSS-01..04).
 */
const OFFICIAL_45_FIXTURES: Array<[string, string, number, SeverityRating]> = [
  // Part 1: 30 Sourced Real-World CVE / FIRST.org Benchmarks
  ['01 CVE-2021-44228', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H', 10.0, 'CRITICAL'],
  ['02 CVE-2019-11510', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H', 9.8, 'CRITICAL'],
  ['03 CVE-2021-41773', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N', 7.5, 'HIGH'],
  ['04 CVE-2021-40444', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:H/I:H/A:H', 9.6, 'CRITICAL'],
  ['05 CVE-2017-0781', 'CVSS:3.1/AV:A/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H', 9.6, 'CRITICAL'],
  ['06 CVE-2021-26855', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N', 9.1, 'CRITICAL'],
  ['07 CVE-2022-22965', 'CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:C/C:H/I:H/A:H', 9.0, 'CRITICAL'],
  ['08 CVE-2021-27065', 'CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H', 8.8, 'HIGH'],
  ['09 CVE-2021-30551', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:H/A:H', 8.8, 'HIGH'],
  ['10 FIRST-EX-08', 'CVSS:3.1/AV:A/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H', 8.8, 'HIGH'],
  ['11 FIRST-EX-15', 'CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:C/C:H/I:H/A:N', 8.7, 'HIGH'],
  ['12 FIRST-EX-16', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:N/A:N', 8.6, 'HIGH'],
  ['13 CVE-2021-3156', 'CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H', 7.8, 'HIGH'],
  ['14 FIRST-EX-18', 'CVSS:3.1/AV:L/AC:L/PR:N/UI:R/S:U/C:H/I:H/A:H', 7.8, 'HIGH'],
  ['15 CVE-2020-16898', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H', 7.5, 'HIGH'],
  ['16 CVE-2022-21449', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:H/A:N', 7.5, 'HIGH'],
  ['17 CVE-2021-34527', 'CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H', 7.2, 'HIGH'],
  ['18 FIRST-EX-09', 'CVSS:3.1/AV:P/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H', 6.8, 'MEDIUM'],
  ['19 FIRST-EX-17', 'CVSS:3.1/AV:A/AC:H/PR:N/UI:N/S:U/C:H/I:H/A:N', 6.8, 'MEDIUM'],
  ['20 CVE-2020-0601', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:H/I:N/A:N', 6.5, 'MEDIUM'],
  ['21 FIRST-EX-03', 'CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N', 6.5, 'MEDIUM'],
  ['22 FIRST-EX-02', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N', 6.1, 'MEDIUM'],
  ['23 CVE-2014-0160', 'CVSS:3.1/AV:N/AC:H/PR:N/UI:N/S:U/C:H/I:N/A:N', 5.9, 'MEDIUM'],
  ['24 CVE-2017-5753', 'CVSS:3.1/AV:L/AC:H/PR:L/UI:N/S:C/C:H/I:N/A:N', 5.6, 'MEDIUM'],
  ['25 CVE-2018-13379-VAR', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N', 5.3, 'MEDIUM'],
  ['26 CVE-2016-10229', 'CVSS:3.1/AV:P/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:H', 4.6, 'MEDIUM'],
  ['27 FIRST-EX-11', 'CVSS:3.1/AV:N/AC:H/PR:L/UI:R/S:C/C:L/I:L/A:N', 4.4, 'MEDIUM'],
  ['28 FIRST-EX-14', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:N/I:L/A:N', 4.3, 'MEDIUM'],
  ['29 FIRST-EX-19', 'CVSS:3.1/AV:P/AC:H/PR:N/UI:N/S:U/C:L/I:N/A:N', 2.0, 'LOW'],
  ['30 FIRST-EX-12', 'CVSS:3.1/AV:L/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N', 1.8, 'LOW'],

  // Part 2: 15 Mathematical Boundary & Edge-Case Fixtures
  ['31 EDGE-ZERO', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N', 0.0, 'NONE'],
  ['32 EDGE-MIN-NZ', 'CVSS:3.1/AV:P/AC:H/PR:H/UI:R/S:U/C:N/I:N/A:L', 1.6, 'LOW'],
  ['33 EDGE-LOCAL-MIN', 'CVSS:3.1/AV:L/AC:H/PR:H/UI:R/S:U/C:N/I:L/A:N', 1.8, 'LOW'],
  ['34 EDGE-ADJ-MIN', 'CVSS:3.1/AV:A/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N', 1.8, 'LOW'],
  ['35 EDGE-NET-MIN', 'CVSS:3.1/AV:N/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N', 2.0, 'LOW'],
  ['36 EDGE-ADMIN-LOW', 'CVSS:3.1/AV:N/AC:L/PR:H/UI:R/S:U/C:L/I:L/A:N', 3.5, 'LOW'],
  ['37 EDGE-AUTH-MULTI', 'CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:U/C:L/I:L/A:L', 5.5, 'MEDIUM'],
  ['38 EDGE-UNAUTH-TRI', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:U/C:L/I:L/A:L', 6.3, 'MEDIUM'],
  ['39 EDGE-API-MUTATE', 'CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:L/I:L/A:L', 6.3, 'MEDIUM'],
  ['40 EDGE-FULL-LOW', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:L/A:L', 7.3, 'HIGH'],
  ['41 EDGE-SCOPE-CHG', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:L/I:L/A:L', 8.3, 'HIGH'],
  ['42 EDGE-ROUND-01', 'CVSS:3.1/AV:N/AC:H/PR:L/UI:N/S:U/C:L/I:L/A:L', 5.0, 'MEDIUM'],
  ['43 EDGE-ROUND-02', 'CVSS:3.1/AV:A/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:N', 6.1, 'MEDIUM'],
  ['44 EDGE-ROUND-03', 'CVSS:3.1/AV:A/AC:L/PR:H/UI:N/S:C/C:H/I:H/A:N', 8.1, 'HIGH'],
  ['45 EDGE-MAX-CRIT', 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:N/A:H', 10.0, 'CRITICAL'],
];

/** Official FIRST.org CVSS v3.1 Appendix A integer Roundup(input) reference. */
function firstOrgAppendixARoundup(input: number): number {
  const intInput = Math.round(input * 100000);
  if (intInput % 10000 === 0) {
    return intInput / 100000.0;
  }
  return (Math.floor(intInput / 10000) + 1) / 10.0;
}

describe('CVSS 3.1 Official 45-Vector Parity & Exhaustive 2,592-Combination Suite', () => {
  it.each(OFFICIAL_45_FIXTURES)(
    'matches FIRST.org / NVD benchmark %s (%s -> %s %s)',
    (_id, vector, expectedScore, expectedSeverity) => {
      const result = calculateCvss31(vector);
      expect(result.baseScore).toBe(expectedScore);
      expect(result.severity).toBe(expectedSeverity);
    },
  );

  it('enforces all 6 negative parser rejection fixtures (NEG-01..NEG-06) and rejects temporal/env metrics', () => {
    // NEG-01: Duplicate metric key
    expect(() =>
      parseCvssVector('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N/AV:L'),
    ).toThrow(/Duplicate metric key/i);
    // NEG-02: Missing mandatory metric
    expect(() =>
      parseCvssVector('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N'),
    ).toThrow(/Missing mandatory Base metric/i);
    // NEG-03: Unsupported CVSS version prefix
    expect(() =>
      parseCvssVector('CVSS:3.0/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N'),
    ).toThrow(/CVSS:3\.1\//);
    // NEG-04: Unknown metric key
    expect(() =>
      parseCvssVector('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N/ZZ:X'),
    ).toThrow(/Unknown metric key/i);
    // NEG-05: Unrecognized metric value
    expect(() =>
      parseCvssVector('CVSS:3.1/AV:X/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N'),
    ).toThrow(/Invalid value 'X' for metric 'AV'/i);
    // NEG-06: Missing colon delimiter
    expect(() =>
      parseCvssVector('CVSS:3.1/AVN/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N'),
    ).toThrow(/Malformed metric segment/i);
    // Temporal metric rejected in MVP Base-only engine
    expect(() =>
      parseCvssVector('CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H/E:P'),
    ).toThrow(/Unknown metric key/i);
    // Order-insensitive parsing yields identical baseScore
    const reordered = calculateCvss31('CVSS:3.1/A:H/I:H/C:H/S:U/UI:N/PR:N/AC:L/AV:N');
    expect(reordered.baseScore).toBe(9.8);
    expect(reordered.severity).toBe('CRITICAL');
  });

  it('satisfies all mathematical invariants and matches FIRST.org Appendix A across all 2,592 valid base combinations', () => {
    const AVs: AttackVector[] = ['N', 'A', 'L', 'P'];
    const ACs: AttackComplexity[] = ['L', 'H'];
    const PRs: PrivilegesRequired[] = ['N', 'L', 'H'];
    const UIs: UserInteraction[] = ['N', 'R'];
    const Ss: Scope[] = ['U', 'C'];
    const IMPs: ImpactMetric[] = ['N', 'L', 'H'];

    let count = 0;
    const scoreMap = new Map<string, number>();

    for (const AV of AVs) {
      for (const AC of ACs) {
        for (const PR of PRs) {
          for (const UI of UIs) {
            for (const S of Ss) {
              for (const C of IMPs) {
                for (const I of IMPs) {
                  for (const A of IMPs) {
                    count += 1;
                    const vec = `CVSS:3.1/AV:${AV}/AC:${AC}/PR:${PR}/UI:${UI}/S:${S}/C:${C}/I:${I}/A:${A}`;
                    const res = calculateCvss31(vec);
                    scoreMap.set(vec, res.baseScore);

                    // Bound & 1-decimal-place precision invariant
                    expect(res.baseScore).toBeGreaterThanOrEqual(0.0);
                    expect(res.baseScore).toBeLessThanOrEqual(10.0);
                    expect(Math.round(res.baseScore * 10) / 10).toBe(res.baseScore);

                    // Zero Impact Identity
                    if (C === 'N' && I === 'N' && A === 'N') {
                      expect(res.baseScore).toBe(0.0);
                      expect(res.severity).toBe('NONE');
                    } else {
                      expect(res.baseScore).toBeGreaterThan(0.0);
                    }

                    // Exact FIRST.org Appendix A Roundup parity using unrounded subscores
                    const avW = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 }[AV];
                    const acW = { L: 0.77, H: 0.44 }[AC];
                    const prW =
                      S === 'C'
                        ? { N: 0.85, L: 0.68, H: 0.5 }[PR]
                        : { N: 0.85, L: 0.62, H: 0.27 }[PR];
                    const uiW = { N: 0.85, R: 0.62 }[UI];
                    const impW = { N: 0, L: 0.22, H: 0.56 };
                    const iss = 1 - (1 - impW[C]) * (1 - impW[I]) * (1 - impW[A]);
                    const impact =
                      S === 'U' ? 6.42 * iss : 7.52 * (iss - 0.029) - 3.25 * Math.pow(iss - 0.02, 15);
                    const exploitability = 8.22 * avW * acW * prW * uiW;
                    const rawScore =
                      impact <= 0
                        ? 0
                        : S === 'U'
                          ? Math.min(impact + exploitability, 10)
                          : Math.min(1.08 * (impact + exploitability), 10);
                    expect(res.baseScore).toBe(firstOrgAppendixARoundup(rawScore));
                  }
                }
              }
            }
          }
        }
      }
    }

    expect(count).toBe(2592);

    // Monotonicity check: increasing C from N -> L -> H never decreases score
    for (const AV of AVs) {
      for (const AC of ACs) {
        for (const PR of PRs) {
          for (const UI of UIs) {
            for (const S of Ss) {
              const sN = scoreMap.get(`CVSS:3.1/AV:${AV}/AC:${AC}/PR:${PR}/UI:${UI}/S:${S}/C:N/I:L/A:N`)!;
              const sL = scoreMap.get(`CVSS:3.1/AV:${AV}/AC:${AC}/PR:${PR}/UI:${UI}/S:${S}/C:L/I:L/A:N`)!;
              const sH = scoreMap.get(`CVSS:3.1/AV:${AV}/AC:${AC}/PR:${PR}/UI:${UI}/S:${S}/C:H/I:L/A:N`)!;
              expect(sL).toBeGreaterThanOrEqual(sN);
              expect(sH).toBeGreaterThanOrEqual(sL);
            }
          }
        }
      }
    }

    // Verify roundup handles IEEE-754 noise safely
    expect(roundup(4.000000000000001)).toBe(4.0);
    expect(roundup(4.02)).toBe(4.1);
  });
});
