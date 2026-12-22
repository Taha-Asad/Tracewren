import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AppController } from './app.controller.js';

describe('AppController (all route delegations)', () => {
  const appService = {
    getHello: vi.fn().mockReturnValue('Hello World!'),
    getPublicPrograms: vi.fn().mockResolvedValue([]),
    getPublicProgramBySlug: vi.fn().mockResolvedValue({ slug: 'core' }),
    getPrograms: vi.fn().mockResolvedValue([]),
    createProgram: vi.fn().mockResolvedValue({ success: true, program: {} }),
    getDefenders: vi.fn().mockResolvedValue([]),
    getReports: vi.fn().mockResolvedValue([]),
    createReport: vi.fn().mockResolvedValue({ success: true, report: {} }),
    assignDefender: vi.fn().mockResolvedValue({ success: true, report: {} }),
    getDiscussions: vi.fn().mockResolvedValue([]),
    postDiscussion: vi.fn().mockResolvedValue({ success: true, message: {} }),
    getRemediation: vi.fn().mockResolvedValue(null),
    postRemediation: vi.fn().mockResolvedValue({ success: true, remediation: {} }),
    getOrgGithub: vi.fn().mockResolvedValue(null),
    saveOrgGithub: vi.fn().mockResolvedValue({ success: true, config: {} }),
  };

  let controller: AppController;

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new AppController(appService as any);
  });

  it('delegates all 17 v1/* routes with authorized orgId and userId', async () => {
    await controller.getPublicPrograms();
    expect(appService.getPublicPrograms).toHaveBeenCalledOnce();

    await controller.getPublicProgramBySlug('core');
    expect(appService.getPublicProgramBySlug).toHaveBeenCalledWith('core');

    await controller.getPrograms('org-1');
    expect(appService.getPrograms).toHaveBeenCalledWith('org-1');

    await controller.createProgram('user-1', 'org-1', { name: 'P', slug: 'p', orgSlug: 'spoofed', organizationId: 'evil' });
    expect(appService.createProgram).toHaveBeenCalledWith(
      { name: 'P', slug: 'p', organizationId: 'org-1', orgSlug: undefined },
      'user-1',
    );

    await controller.getDefenders('org-1');
    expect(appService.getDefenders).toHaveBeenCalledWith('org-1');

    // Member removal goes through the audited key-lifecycle offboard route (FR-3.8a), not a bare DELETE.
    expect((controller as unknown as Record<string, unknown>).revokeDefender).toBeUndefined();

    await controller.getReports('org-1', '25', 'cur', 'login');
    expect(appService.getReports).toHaveBeenCalledWith('org-1', { limit: 25, cursor: 'cur', q: 'login' });

    await controller.createReport('org-1', { title: 'Bug', organizationId: 'evil', orgSlug: 'spoofed' });
    expect(appService.createReport).toHaveBeenCalledWith({
      title: 'Bug',
      organizationId: 'org-1',
      orgSlug: undefined,
    });

    // FR-4.4: rescoring goes through the audited POST v1/reports/:id/cvss only.
    expect((controller as unknown as Record<string, unknown>).patchCvss).toBeUndefined();

    await controller.assignDefender('rep-1', 'org-1', { defenderId: 'u-2' }, 'user-1');
    expect(appService.assignDefender).toHaveBeenCalledWith('rep-1', { defenderId: 'u-2' }, 'org-1', 'user-1');

    await controller.getDiscussions('rep-1', 'org-1');
    expect(appService.getDiscussions).toHaveBeenCalledWith('rep-1', 'org-1');

    await controller.postDiscussion('rep-1', 'user-1', 'org-1', { content: 'hi', recipientSetVersion: 1 });
    expect(appService.postDiscussion).toHaveBeenCalledWith(
      'rep-1',
      { content: 'hi', recipientSetVersion: 1, organizationId: 'org-1', userId: 'user-1' },
      'org-1',
    );

    // A client-supplied userId/organizationId can never override the authenticated caller (BYP-012).
    await controller.postDiscussion('rep-1', 'user-1', 'org-1', { content: 'x', userId: 'attacker', organizationId: 'org-evil' } as any);
    expect(appService.postDiscussion).toHaveBeenLastCalledWith(
      'rep-1',
      expect.objectContaining({ userId: 'user-1', organizationId: 'org-1' }),
      'org-1',
    );

    await controller.getRemediation('rep-1', 'org-1');
    expect(appService.getRemediation).toHaveBeenCalledWith('rep-1', 'org-1');

    await controller.postRemediation('rep-1', 'org-1', 'user-1', { status: 'DEPLOYED' });
    // The acting user comes from the session for the audit row, never from the body.
    expect(appService.postRemediation).toHaveBeenCalledWith('rep-1', { status: 'DEPLOYED' }, 'org-1', 'user-1');

    await controller.getOrgGithub('org-1', 'user-1');
    expect(appService.getOrgGithub).toHaveBeenCalledWith('org-1', 'user-1');

    await controller.saveOrgGithub('org-1', 'user-1', { selectedRepo: 'a/b' });
    expect(appService.saveOrgGithub).toHaveBeenCalledWith('org-1', { selectedRepo: 'a/b' }, 'user-1');
  });
});
