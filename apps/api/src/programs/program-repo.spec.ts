import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpException } from '@nestjs/common';
import { encryptGithubPat } from '../crypto/secret-envelope.util.js';
import { checkProgramRepo, listAccountRepos, loadGithubConnection, repoForFixes, type GithubConnection } from './program-repo.js';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const connection: GithubConnection = { account: 'Acme', repo: 'Acme/api', branch: 'release', token: 'ghp_saved' };
const status = async (p: Promise<unknown>) => {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(HttpException);
  return (err as HttpException).getStatus();
};

describe('DEC-047 program repository', () => {
  const github = vi.fn();
  beforeEach(() => { github.mockReset(); vi.stubGlobal('fetch', github); });
  afterEach(() => vi.unstubAllGlobals());

  it('accepts a repository of the connected account and keeps the name and release branch GitHub gives', async () => {
    github.mockResolvedValueOnce(json({ full_name: 'Acme/Web', default_branch: 'trunk' }));
    expect(await checkProgramRepo(' https://github.com/acme/web.git ', connection)).toEqual({ repo: 'Acme/Web', branch: 'trunk' });
    expect(github.mock.calls[0][0]).toMatch(/\/repos\/acme\/web$/);
    expect(github.mock.calls[0][1].headers.Authorization).toBe('Bearer ghp_saved');
    // The repository chosen in Settings keeps the branch chosen in Settings.
    github.mockResolvedValueOnce(json({ full_name: 'Acme/api', default_branch: 'main' }));
    expect(await checkProgramRepo('acme/API', connection)).toEqual({ repo: 'Acme/api', branch: 'release' });
  });

  it('refuses another account, a malformed name and a missing connection without asking GitHub', async () => {
    expect(await status(checkProgramRepo('someone-else/api', connection))).toBe(422);
    for (const bad of ['acme', 'acme/..', 'acme/a/b', 'acme/a?x=1']) expect(await status(checkProgramRepo(bad, connection)), bad).toBe(422);
    expect(await status(checkProgramRepo('acme/api', null))).toBe(409);
    expect(github).not.toHaveBeenCalled();
  });

  it('refuses a repository that GitHub moved to another account', async () => {
    github.mockResolvedValueOnce(json({ full_name: 'stranger/api', default_branch: 'main' }));
    expect(await status(checkProgramRepo('acme/old', connection))).toBe(422);
  });

  it.each([
    ['a repository the token cannot see', json({}, 404), 422],
    ['a refused token', json({}, 401), 409],
    ['a forbidden token', json({}, 403), 409],
    ['a rate limit', json({}, 403, { 'x-ratelimit-remaining': '0' }), 429],
    ['a rate limit told only by the message', json({ message: 'You have exceeded a secondary rate limit' }, 403), 429],
    ['an outage', json({}, 500), 502],
  ])('answers %s with a clear refusal', async (_name, answer, expected) => {
    github.mockResolvedValueOnce(answer);
    expect(await status(checkProgramRepo('acme/api', connection))).toBe(expected);
  });

  it('refuses when GitHub does not answer', async () => {
    github.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await status(checkProgramRepo('acme/api', connection))).toBe(502);
  });

  it('lists only the connected account, once each, across pages', async () => {
    const page = Array.from({ length: 100 }, (_, i) => ({ full_name: i ? `acme/r${i}` : 'other/private' }));
    github.mockResolvedValueOnce(json(page)).mockResolvedValueOnce(json([{ full_name: 'acme/API' }, { full_name: 'acme/last' }]));
    const names = await listAccountRepos(connection);
    expect([names[0], names.at(-1), names.length]).toEqual(['Acme/api', 'acme/last', 101]);
    expect(names).not.toContain('other/private');
    expect(github).toHaveBeenCalledTimes(2);
  });

  it('uses the program repository, falls back to Settings, and stops when the account was changed', () => {
    expect(repoForFixes({ githubRepo: 'acme/web', githubBranch: 'trunk' }, connection)).toEqual({ repo: 'acme/web', branch: 'trunk', token: 'ghp_saved' });
    expect(repoForFixes({ githubRepo: null }, connection)).toEqual({ repo: 'Acme/api', branch: 'release', token: 'ghp_saved' });
    expect(() => repoForFixes({ githubRepo: 'former/web' }, connection)).toThrow('Choose the repository again');
    expect(() => repoForFixes({ githubRepo: 'acme/web' }, null)).toThrow('Connect a GitHub account');
  });

  it('reads the connection only when both a repository and a token are saved', async () => {
    process.env.TOTP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
    const cipher = encryptGithubPat('ghp_saved');
    const load = (config: object | undefined, token: string) => {
      const $queryRaw = vi.fn().mockResolvedValueOnce(config ? [config] : []).mockResolvedValueOnce([{ token_cipher: token }]);
      return loadGithubConnection({ withTenantContext: (_o: string, fn: (tx: unknown) => unknown) => fn({ $queryRaw }) } as never, 'org');
    };
    expect(await load({ selected_repo: 'Acme/api', selected_branch: 'release' }, cipher)).toEqual(connection);
    expect(await load({ selected_repo: 'Acme/api', selected_branch: null }, '')).toBeNull();
    expect(await load({ selected_repo: '', selected_branch: 'main' }, cipher)).toBeNull();
    expect(await load(undefined, cipher)).toBeNull();
  });
});
