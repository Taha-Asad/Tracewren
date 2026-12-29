import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { proveCommit } from './commit-proof.js';
import { needsCommitProof, saveRemediationRecord } from './remediation-record.helper.js';

const SHA = 'a'.repeat(40), HEAD = 'b'.repeat(40);
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const commit = { sha: SHA, commit: { message: 'Fix', verification: { verified: true } } };
const ahead = { status: 'ahead', ahead_by: 1, behind_by: 0, total_commits: 1, commits: [{ sha: HEAD }] };
const ask = (over: object = {}) => proveCommit({ repoName: 'acme/api', commitSha: SHA, targetBranch: 'main', token: 't', ...over });
const refusal = async (p: Promise<unknown>) => {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(HttpException);
  return [(err as HttpException).getStatus(), ((err as HttpException).getResponse() as { code?: string }).code];
};

describe('FR-6.2 commit proof', () => {
  const github = vi.fn();
  beforeEach(() => { github.mockReset(); vi.stubGlobal('fetch', github); });
  afterEach(() => vi.unstubAllGlobals());

  it('returns what GitHub confirmed, asking with commit as base and branch as head', async () => {
    github.mockResolvedValueOnce(json(commit)).mockResolvedValueOnce(json(ahead));
    expect(await ask()).toEqual({ repoName: 'acme/api', commitSha: SHA, targetBranch: 'main', branchHeadSha: HEAD, signatureVerified: true });
    expect(github.mock.calls[1][0]).toContain(`/compare/${SHA}...main`);
  });

  it.each(['behind', 'diverged'])('refuses a commit that is %s the release branch', async (status) => {
    github.mockResolvedValueOnce(json(commit)).mockResolvedValueOnce(json({ status }));
    expect(await refusal(ask())).toEqual([422, 'COMMIT_NOT_FOUND_OR_NOT_ANCESTOR']);
  });

  it.each([
    ['missing commit', json({}, 404), [422, 'COMMIT_NOT_FOUND_OR_NOT_ANCESTOR']],
    ['refused token', json({}, 401), [422, 'GITHUB_AUTH_OR_PERMISSION_ERROR']],
    ['forbidden', json({ message: 'Resource not accessible' }, 403, { 'x-ratelimit-remaining': '50' }), [422, 'GITHUB_AUTH_OR_PERMISSION_ERROR']],
    ['rate limit by header', json({}, 403, { 'x-ratelimit-remaining': '0' }), [503, 'GITHUB_RATE_LIMIT_OR_OUTAGE']],
    ['secondary rate limit by message', json({ message: 'You have exceeded a secondary rate limit' }, 403), [503, 'GITHUB_RATE_LIMIT_OR_OUTAGE']],
    ['too many requests', json({}, 429), [503, 'GITHUB_RATE_LIMIT_OR_OUTAGE']],
    ['GitHub outage', json({}, 502), [503, 'GITHUB_RATE_LIMIT_OR_OUTAGE']],
  ])('maps %s to its FR-6.4 error', async (_name, answer, expected) => {
    github.mockResolvedValueOnce(answer);
    expect(await refusal(ask())).toEqual(expected);
  });

  it.each([
    ['a rate limit', json({ message: 'secondary rate limit' }, 403), [503, 'GITHUB_RATE_LIMIT_OR_OUTAGE']],
    ['a refused token', json({}, 403), [422, 'GITHUB_AUTH_OR_PERMISSION_ERROR']],
    ['an unknown branch', json({}, 404), [422, 'COMMIT_NOT_FOUND_OR_NOT_ANCESTOR']],
  ])('does not call %s in the branch check "not merged"', async (_name, answer, expected) => {
    github.mockResolvedValueOnce(json(commit)).mockResolvedValueOnce(answer);
    expect(await refusal(ask())).toEqual(expected);
  });

  it('refuses when GitHub cannot be reached, a short id, or no repository', async () => {
    github.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await refusal(ask())).toEqual([503, 'GITHUB_RATE_LIMIT_OR_OUTAGE']);
    expect((await refusal(ask({ commitSha: 'abc1234' })))[0]).toBe(400);
    expect((await refusal(ask({ repoName: '' })))[0]).toBe(400);
  });

  it('needs a new answer for another commit or branch, and none for the one already checked', () => {
    const active = { commitSha: SHA, targetBranch: 'main' };
    expect(needsCommitProof({ commitSha: SHA.toUpperCase(), targetBranch: 'main' }, active)).toBe(false);
    expect(needsCommitProof({ commitSha: SHA }, active)).toBe(false);
    expect(needsCommitProof({ commitSha: SHA, targetBranch: 'dev' }, active)).toBe(true);
    expect(needsCommitProof({ commitSha: HEAD }, active)).toBe(true);
    expect(needsCommitProof({ commitSha: SHA }, null)).toBe(true);
  });

  it('never stores a commit without an answer from GitHub', async () => {
    const tx = { remediationRecord: { create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn().mockResolvedValue({ id: 'r', status: 'PROPOSED', evidenceType: 'CODE_COMMIT', commitSha: SHA, targetBranch: 'main' }) } };
    const save = (state: string, body: object, proof: object | null = null) =>
      saveRemediationRecord(tx as never, { appendEvent: vi.fn() } as never, { report: { id: 'x', state, remediationAttemptNo: 1, organization: { slug: 's' } }, organizationId: 'o', actorUserId: 'u', body, proof: proof as never });
    expect((await refusal(save('ACCEPTED', { commitSha: SHA })))[0]).toBe(422);
    expect((await refusal(save('ACCEPTED', { commitSha: SHA }, { commitSha: HEAD })))[0]).toBe(422);
    expect((await refusal(save('ACCEPTED', {})))[0]).toBe(400);
    expect((await refusal(save('FIX_PROPOSED', { commitSha: HEAD })))[0]).toBe(422);
    expect((await refusal(save('FIX_PROPOSED', { commitSha: SHA, targetBranch: 'dev' })))[0]).toBe(422);
    for (const f of [tx.remediationRecord.create, tx.remediationRecord.update, tx.remediationRecord.updateMany]) expect(f).not.toHaveBeenCalled();
  });
});
