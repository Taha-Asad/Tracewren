import { BadRequestException } from '@nestjs/common';
import { Prisma, ReportState } from '@prisma/client';
import { computeReportDisplayId } from './display-id.js';
import { reportLifecycleFields } from './report-lifecycle-fields.js';
import { slaSeverityForScore } from './sla-policy.js';

export interface ReportListQuery {
  limit?: number;
  /** The nextCursor of the previous page. */
  cursor?: string;
  /** Searches the readable fields only: report number, asset and kind of bug. Titles are sealed. */
  q?: string;
}

export interface ReportListPage {
  items: Array<Record<string, unknown>>;
  nextCursor: string | null;
  total: number;
}

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEVERITY = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' } as const;

const LIST_INCLUDE = {
  program: { select: { id: true, name: true, slug: true } },
  assignedDefender: { select: { id: true, fullName: true, email: true } },
  hunter: { select: { id: true, fullName: true, email: true } },
  acknowledgment: { select: { displayName: true, status: true } },
  _count: { select: { cvssHistory: true } },
  remediations: {
    orderBy: { attemptNo: 'desc' },
    take: 1,
    select: { id: true, attemptNo: true, status: true, deploymentEnv: true, deployedVersion: true, commitSha: true },
  },
} satisfies Prisma.ReportInclude;

function decodeCursor(cursor: string): { createdAt: Date; id: string } {
  const [time, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const createdAt = new Date(time ?? '');
  if (Number.isNaN(createdAt.getTime()) || !UUID_RE.test(id ?? '')) throw new BadRequestException('cursor is not valid.');
  return { createdAt, id };
}

export async function listReports(tx: Prisma.TransactionClient, organizationId: string, query: ReportListQuery): Promise<ReportListPage> {
  const take = Math.min(Math.max(Math.trunc(query.limit || DEFAULT_LIMIT), 1), MAX_LIMIT);
  const q = query.q?.trim();
  const where: Prisma.ReportWhereInput = {
    organizationId,
    ...(q
      ? {
          OR: [
            { displayId: { contains: q, mode: 'insensitive' } },
            { assetScope: { contains: q, mode: 'insensitive' } },
            ...(UUID_RE.test(q) ? [{ id: q }] : []),
          ],
        }
      : {}),
  };
  const after = query.cursor ? decodeCursor(query.cursor) : null;
  const rows = await tx.report.findMany({
    where: after ? { AND: [where, { OR: [{ createdAt: { lt: after.createdAt } }, { createdAt: after.createdAt, id: { lt: after.id } }] }] } : where,
    include: LIST_INCLUDE,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: take + 1,
  });
  const total = await tx.report.count({ where });
  const page = rows.slice(0, take);
  const last = page.at(-1);
  const used = new Set(page.map((r) => r.displayId).filter(Boolean) as string[]);
  return {
    items: page.map((r) => toListItem(r, displayIdFor(r, organizationId, used))),
    nextCursor: rows.length > take && last ? Buffer.from(`${last.createdAt.toISOString()}|${last.id}`).toString('base64url') : null,
    total,
  };
}

function displayIdFor(r: { displayId: string | null; program?: { name: string; slug: string } | null }, organizationId: string, used: Set<string>): string {
  if (r.displayId) return r.displayId;
  let seq = 1;
  let id = computeReportDisplayId(r.program?.name || r.program?.slug, organizationId, seq);
  while (used.has(id)) id = computeReportDisplayId(r.program?.name || r.program?.slug, organizationId, ++seq);
  used.add(id);
  return id;
}

const STATUS: Partial<Record<ReportState, string>> = {
  ACCEPTED: 'Triaged',
  RETEST_PENDING: 'Retest pending',
  FIX_PROPOSED: 'Retest pending',
  VERIFIED_INTERNAL: 'Resolved',
  VERIFIED_RESEARCHER: 'Resolved',
};

type Row = Prisma.ReportGetPayload<{ include: typeof LIST_INCLUDE }>;

function toListItem(r: Row, id: string): Record<string, unknown> {
  const score = r.cvssScore === null ? null : Number(r.cvssScore);
  const suggested = r.cvssSuggested === null || r.cvssSuggested === undefined ? null : Number(r.cvssSuggested);
  const shown = score ?? suggested;
  const latest = r.remediations?.[0] ?? null;
  return {
    id,
    reportId: id,
    uuid: r.id,
    title: r.titleCiphertext,
    summary: r.encryptedPayload,
    // Null until somebody gives a score: a missing score is said, not guessed.
    severity: shown === null ? null : SEVERITY[slaSeverityForScore(shown)],
    cvss: shown,
    ...reportLifecycleFields(r),
    /** What the researcher suggested, and whether the team has set its own score yet (G-18). */
    cvssSuggested: suggested,
    cvssAssessed: (r._count?.cvssHistory ?? 0) > 0,
    status: STATUS[r.state] ?? 'Under review',
    state: r.state,
    stateVersion: r.stateVersion,
    remediationAttemptNo: r.remediationAttemptNo,
    retestTimeoutDue: r.retestTimeoutDue?.toISOString() ?? null,
    latestRemediation: latest,
    environment: latest?.deploymentEnv ?? null,
    version: latest?.deployedVersion ?? null,
    assignedDefender: r.assignedDefender ? r.assignedDefender.fullName || r.assignedDefender.email : 'Unassigned',
    assignedDefenderId: r.assignedDefenderId,
    assignedDefenderEmail: r.assignedDefender?.email,
    targetAsset: r.assetScope,
    operationalLabel: r.operationalLabel,
    programSlug: r.program?.slug || 'security',
    reporter: r.reporterLabel || (r.hunter ? r.hunter.fullName || r.hunter.email : 'Anonymous Researcher'),
    acknowledgment: r.acknowledgment ?? null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: (r.updatedAt ?? r.createdAt).toISOString(),
  };
}
