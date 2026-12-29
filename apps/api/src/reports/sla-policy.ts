/**
 * Class A SLA targets (SRS FR-5.4): Critical 48h triage / 14d fix, High 72h / 30d,
 * Medium 7d / 90d, Low 14d / 180d. Severity uses the CVSS qualitative bands
 * (Critical >= 9.0, High >= 7.0, Medium >= 4.0, otherwise Low).
 * A report without a usable score falls back to the Low band (longest window), so a missing
 * score never produces an early breach alert. That fallback is a stated assumption (DEC-028).
 */
export type SlaSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const SLA_TARGETS: Readonly<Record<SlaSeverity, { triageMs: number; remediationMs: number }>> = {
  CRITICAL: { triageMs: 48 * HOUR_MS, remediationMs: 14 * DAY_MS },
  HIGH: { triageMs: 72 * HOUR_MS, remediationMs: 30 * DAY_MS },
  MEDIUM: { triageMs: 7 * DAY_MS, remediationMs: 90 * DAY_MS },
  LOW: { triageMs: 14 * DAY_MS, remediationMs: 180 * DAY_MS },
};

type ScoreLike = number | string | { toString(): string } | null | undefined;

export function slaSeverityForScore(score: ScoreLike): SlaSeverity {
  if (score === null || score === undefined) return 'LOW';
  const value = typeof score === 'number' ? score : Number(score.toString());
  if (!Number.isFinite(value)) return 'LOW';
  if (value >= 9) return 'CRITICAL';
  if (value >= 7) return 'HIGH';
  if (value >= 4) return 'MEDIUM';
  return 'LOW';
}

export function slaTriageDueFor(score: ScoreLike, from: Date): Date {
  return new Date(from.getTime() + SLA_TARGETS[slaSeverityForScore(score)].triageMs);
}

export function slaRemediationDueFor(score: ScoreLike, from: Date): Date {
  return new Date(from.getTime() + SLA_TARGETS[slaSeverityForScore(score)].remediationMs);
}
