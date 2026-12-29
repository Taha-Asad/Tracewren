import type { PrismaService } from './database/prisma.service.js';
import { SLA_TARGETS, type SlaSeverity } from './reports/sla-policy.js';

/**
 * FR-1.5a / FR-2.4 public program discovery. Public pages carry no tenant context, so under FORCE RLS
 * the runtime role reads programs only through bbt_core.fn_public_program_directory_v2, which returns
 * public-safe columns of PUBLIC programs of onboarded organizations (no report or member counts).
 */
interface DirectoryRow {
  program_id: string;
  organization_id: string;
  name: string;
  slug: string;
  policy_markdown: string;
  in_scope_assets: string[] | null;
  out_of_scope_assets: string[] | null;
  created_at: Date;
  org_name: string;
  org_slug: string;
  org_domain: string | null;
  org_domain_verified: boolean;
  contact_email: string | null;
  submissions_paused: boolean;
}

export interface PublicProgram {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  visibility: 'PUBLIC';
  policyMarkdown: string;
  inScope: string[];
  outOfScope: string[];
  createdAt: Date;
  contactEmail: string | null;
  submissionsPaused: boolean;
  /** Where the company's banner is (DEC-049). Only on a single program, not in the list. */
  banner?: string | null;
  /** Working targets every program is held to (FR-5.4), so researchers know when to expect an answer. */
  targets: ReturnType<typeof publicTargets>;
  organization: { id: string; name: string; slug: string; domain: string | null; domainVerified: boolean };
}

const HOUR_MS = 60 * 60 * 1000;

/** The same targets the report clocks run on, in hours and days. */
export function publicTargets() {
  return (Object.keys(SLA_TARGETS) as SlaSeverity[]).map((severity) => ({
    severity,
    firstReplyHours: SLA_TARGETS[severity].triageMs / HOUR_MS,
    fixDays: SLA_TARGETS[severity].remediationMs / (24 * HOUR_MS),
  }));
}

export function mapDirectoryRow(row: DirectoryRow): PublicProgram {
  return {
    id: row.program_id,
    organizationId: row.organization_id,
    name: row.name,
    slug: row.slug,
    visibility: 'PUBLIC',
    policyMarkdown: row.policy_markdown,
    inScope: row.in_scope_assets ?? [],
    outOfScope: row.out_of_scope_assets ?? [],
    createdAt: row.created_at,
    contactEmail: row.contact_email ?? null,
    submissionsPaused: row.submissions_paused === true,
    targets: publicTargets(),
    organization: {
      id: row.organization_id,
      name: row.org_name,
      slug: row.org_slug,
      domain: row.org_domain,
      domainVerified: row.org_domain_verified,
    },
  };
}

export async function fetchPublicPrograms(prisma: PrismaService): Promise<PublicProgram[]> {
  const rows = await prisma.$queryRaw<DirectoryRow[]>`SELECT * FROM bbt_core.fn_public_program_directory_v2(NULL)`;
  return rows.map(mapDirectoryRow);
}

export async function fetchPublicProgramBySlug(prisma: PrismaService, slug: string): Promise<PublicProgram | null> {
  const clean = typeof slug === 'string' ? slug.toLowerCase().trim() : '';
  if (!clean) return null;
  const rows = await prisma.$queryRaw<DirectoryRow[]>`SELECT * FROM bbt_core.fn_public_program_directory_v2(${clean})`;
  if (!rows[0]) return null;
  const banners = await prisma.$queryRaw<Array<{ sha256: string }>>`SELECT sha256 FROM bbt_core.fn_public_program_banner(${clean}, false)`;
  const version = banners[0]?.sha256.slice(0, 16);
  return { ...mapDirectoryRow(rows[0]), banner: version ? `/api/v1/public/programs/${encodeURIComponent(clean)}/banner?v=${version}` : null };
}
