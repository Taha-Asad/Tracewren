import { describe, it, expect, vi } from 'vitest';
import { fetchPublicPrograms, publicTargets, fetchPublicProgramBySlug } from './public-programs.helper.js';

const row = {
  program_id: 'p-1',
  organization_id: 'org-1',
  name: 'Public Web',
  slug: 'public-web',
  policy_markdown: '# Policy',
  in_scope_assets: ['https://app.acme.com'],
  out_of_scope_assets: null,
  created_at: new Date('2026-12-01T00:00:00Z'),
  org_name: 'Acme',
  org_slug: 'acme',
  org_domain: 'acme.com',
  org_domain_verified: true,
  contact_email: 'security@acme.com',
  submissions_paused: false,
};

describe('public-programs.helper (FR-1.5a / FR-2.4)', () => {
  it('reads the directory through the definer function and maps public-safe fields only', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValueOnce([row]) } as never;
    const [p] = await fetchPublicPrograms(prisma);
    expect(p).toEqual({
      id: 'p-1',
      organizationId: 'org-1',
      name: 'Public Web',
      slug: 'public-web',
      visibility: 'PUBLIC',
      policyMarkdown: '# Policy',
      inScope: ['https://app.acme.com'],
      outOfScope: [],
      createdAt: row.created_at,
      organization: { id: 'org-1', name: 'Acme', slug: 'acme', domain: 'acme.com', domainVerified: true },
      contactEmail: 'security@acme.com',
      submissionsPaused: false,
      targets: publicTargets(),
    });
    expect(JSON.stringify(p)).not.toMatch(/recovery|count/i);
  });

  it('looks up one slug (normalized) and returns null when absent or blank', async () => {
    const queryRaw = vi.fn().mockResolvedValueOnce([row]).mockResolvedValueOnce([{ sha256: 'ab'.repeat(32) }]).mockResolvedValueOnce([]);
    const prisma = { $queryRaw: queryRaw } as never;
    expect(await fetchPublicProgramBySlug(prisma, '  Public-Web ')).toMatchObject({ slug: 'public-web', banner: '/api/v1/public/programs/public-web/banner?v=abababababababab' });
    expect(queryRaw.mock.calls[0].slice(1)).toEqual(['public-web']);
    expect(await fetchPublicProgramBySlug(prisma, 'missing')).toBeNull();
    expect(await fetchPublicProgramBySlug(prisma, '   ')).toBeNull();
    expect(queryRaw).toHaveBeenCalledTimes(3);
  });

  it('fails closed: a database error propagates instead of returning an empty directory', async () => {
    const prisma = { $queryRaw: vi.fn().mockRejectedValueOnce(new Error('db unavailable')) } as never;
    await expect(fetchPublicPrograms(prisma)).rejects.toThrow('db unavailable');
  });
});
