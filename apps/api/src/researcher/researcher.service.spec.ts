import { describe, expect, it, vi } from 'vitest';
import { ResearcherService } from './researcher.service.js';

const row = { id: 'p-1', name: 'Quiet lab', slug: 'quiet-lab', visibility: 'INVITE_ONLY', policyMarkdown: '', inScopeAssets: [], outOfScopeAssets: [], contactEmail: null, submissionsPausedAt: null, banner: null, recipientSetVersion: 1, createdAt: new Date(0), organization: { id: 'org-1' } };

function service({ role, working = 1, invited = false }: { role?: string; working?: number; invited?: boolean }) {
  const tx = {
    userMembership: { findMany: vi.fn().mockResolvedValue(role ? [{ organizationId: 'org-1', role }] : []) },
    programDefender: { count: vi.fn().mockResolvedValue(working) },
    programResearcher: { findMany: vi.fn().mockResolvedValue(invited ? [{ programId: 'p-1', organizationId: 'org-1', joinedAt: new Date(0) }] : []) },
    program: { findFirst: vi.fn(({ where }: { where: { slug?: string } }) => Promise.resolve(where.slug && where.slug !== row.slug ? null : row)) },
  };
  const run = (_id: string, fn: (t: unknown) => unknown) => fn(tx);
  const keys = { getInvitedProgramKeyringArmor: vi.fn().mockResolvedValue('KEYS') };
  return { tx, keys, researcher: new ResearcherService({ withUserContext: run, withTenantContext: run } as never, {} as never, keys as never) };
}

describe('the page of an invitation-only program', () => {
  it('opens for its own team, asking only for active memberships', async () => {
    const { researcher, tx } = service({ role: 'ORG_OWNER' });
    expect(await researcher.getPage('u-1', ' Quiet-Lab ')).toMatchObject({ id: 'p-1', organizationId: 'org-1' });
    expect(tx.userMembership.findMany.mock.calls[0][0].where).toEqual({ userId: 'u-1', status: 'ACTIVE' });
    expect(await service({ role: 'ORG_DEFENDER' }).researcher.getPage('u-1', 'quiet-lab')).toMatchObject({ id: 'p-1' });
  });

  it('opens for an invited researcher and nobody else', async () => {
    expect(await service({ invited: true }).researcher.getPage('u-1', 'quiet-lab')).toMatchObject({ id: 'p-1' });
    await expect(service({}).researcher.getPage('u-1', 'quiet-lab')).rejects.toMatchObject({ status: 403 });
    await expect(service({ role: 'ORG_OWNER' }).researcher.getPage('u-1', 'other')).rejects.toMatchObject({ status: 403 });
  });

  it('is closed to a removed teammate, whose membership row stays', async () => {
    await expect(service({ role: 'ORG_DEFENDER', working: 0 }).researcher.getPage('u-1', 'quiet-lab')).rejects.toMatchObject({ status: 403 });
  });

  it('does not give its own team the keys to report with', async () => {
    const { researcher, keys } = service({ role: 'ORG_OWNER' });
    await expect(researcher.getKeyring('u-1', 'quiet-lab')).rejects.toMatchObject({ status: 403 });
    expect(keys.getInvitedProgramKeyringArmor).not.toHaveBeenCalled();
  });
});
