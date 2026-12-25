import { describe, it, expect, vi, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as postCommits } from './commits/route';
import { POST as postRepos } from './repos/route';
import { POST as postUser } from './user/route';
import { getApiBaseOrigin, normalizeSafeBranch, normalizeSafeOrg, normalizeSafeRepo, normalizeSafeSha } from './_auth';

const VALID_SESSION = 'f'.repeat(64);

function authReq(url: string, body?: unknown, rawBody?: string, includeSession = true): NextRequest {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (includeSession) {
    headers.cookie = `caulvyn_session=${VALID_SESSION}`;
  }
  return new NextRequest(url, {
    method: 'POST',
    headers,
    body: rawBody !== undefined ? rawBody : JSON.stringify(body ?? {}),
  });
}

describe('Next.js /api/github/* route handlers complete line coverage (P0 hardened)', () => {
  const originalApiUrl = process.env.API_URL;

  afterEach(() => {
    process.env.API_URL = originalApiUrl;
    vi.restoreAllMocks();
  });

  it('covers _auth.ts validators, API base URL normalization, and fail-closed session verification', async () => {
    delete process.env.API_URL;
    expect(getApiBaseOrigin()).toBe('http://127.0.0.1:3001');
    process.env.API_URL = 'https://api.caulvyn.com/api/:path*';
    expect(getApiBaseOrigin()).toBe('https://api.caulvyn.com');

    expect(normalizeSafeRepo(123)).toBeNull();
    expect(normalizeSafeRepo('a/b/../../user')).toBeNull();
    expect(normalizeSafeRepo('https://github.com/acme/core.git')).toBe('acme/core');

    expect(normalizeSafeBranch(undefined)).toBe('main');
    expect(normalizeSafeBranch(123)).toBeNull();
    expect(normalizeSafeBranch('../evil')).toBeNull();
    expect(normalizeSafeBranch('release/v1.0')).toBe('release/v1.0');

    expect(normalizeSafeSha(123)).toBeNull();
    expect(normalizeSafeSha('not-hex!')).toBeNull();
    expect(normalizeSafeSha('abcdef1234')).toBe('abcdef1234');

    expect(normalizeSafeOrg(123)).toBeNull();
    expect(normalizeSafeOrg('../bad')).toBeNull();
    expect(normalizeSafeOrg('acme-org')).toBe('acme-org');

    // Missing session cookie fails closed with 401
    expect((await postUser(authReq('http://localhost/api/github/user', { token: 't' }, undefined, false))).status).toBe(401);

    // Backend /api/auth/me non-200 fails closed with 401
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 401 }));
    expect((await postCommits(authReq('http://localhost/api/github/commits', { repo: 'a/b' }))).status).toBe(401);

    // Backend /api/auth/me network failure fails closed with 401
    fetchSpy.mockRejectedValueOnce(new Error('backend down'));
    expect(
      (await postRepos(new NextRequest('http://localhost/api/github/repos', {
        method: 'POST',
        headers: { authorization: `Bearer ${VALID_SESSION}` },
        body: '{}',
      }))).status,
    ).toBe(401);
  });

  describe('/api/github/commits', () => {
    it('covers validation, path-traversal rejection, 404/401/502, non-array, mapping, and catches', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      const okAuth = () => new Response(JSON.stringify({ user: { id: 'u1' } }), { status: 200 });

      fetchSpy.mockResolvedValueOnce(okAuth());
      expect((await postCommits(authReq('http://localhost/api/github/commits', undefined, 'not-json'))).status).toBe(400);

      fetchSpy.mockResolvedValueOnce(okAuth());
      expect((await postCommits(authReq('http://localhost/api/github/commits', { repo: 'a/b/../../user' }))).status).toBe(400);

      fetchSpy.mockResolvedValueOnce(okAuth());
      expect((await postCommits(authReq('http://localhost/api/github/commits', { repo: 'a/b', branch: '../bad' }))).status).toBe(400);

      fetchSpy.mockResolvedValueOnce(okAuth()).mockResolvedValueOnce(new Response(null, { status: 404 }));
      expect((await postCommits(authReq('http://localhost/api/github/commits', { repo: 'a/b', branch: '' }))).status).toBe(404);

      fetchSpy.mockResolvedValueOnce(okAuth()).mockResolvedValueOnce(new Response(null, { status: 401 }));
      expect((await postCommits(authReq('http://localhost/api/github/commits', { repo: 'a/b', token: 'tok' }))).status).toBe(401);

      fetchSpy.mockResolvedValueOnce(okAuth()).mockResolvedValueOnce(new Response(null, { status: 502 }));
      expect((await postCommits(authReq('http://localhost/api/github/commits', { repo: 'a/b' }))).status).toBe(502);

      fetchSpy.mockResolvedValueOnce(okAuth()).mockResolvedValueOnce(new Response(JSON.stringify({ notArray: true }), { status: 200 }));
      const nonArr = await postCommits(authReq('http://localhost/api/github/commits', { repo: 'a/b' }));
      expect(await nonArr.json()).toEqual({ ok: true, commits: [] });

      fetchSpy.mockResolvedValueOnce(okAuth()).mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              sha: 'abcdef1234567890',
              commit: {
                message: 'Fix auth\n\nDetails',
                author: { name: 'Alice', email: 'a@x.com', date: '2026-12-01T00:00:00Z' },
                verification: { verified: true, reason: 'valid' },
              },
              author: { login: 'alice', avatar_url: 'https://a' },
              html_url: 'https://github.com/a/b/commit/abcdef1234567890',
            },
            { sha: '1234567890abcdef' },
          ]),
          { status: 200 },
        ),
      );
      const okRes = await postCommits(
        authReq('http://localhost/api/github/commits', {
          repo: 'https://github.com/a/b.git',
          branch: 'dev',
          token: 'ghp_123',
        }),
      );
      const okBody = await okRes.json();
      expect(okBody.ok).toBe(true);
      expect(okBody.commits).toHaveLength(2);
      expect(okBody.commits[1].message).toBe('No commit message');

      fetchSpy.mockResolvedValueOnce(okAuth()).mockRejectedValueOnce(new Error('network boom'));
      expect((await postCommits(authReq('http://localhost/api/github/commits', { repo: 'a/b' }))).status).toBe(500);
    });
  });

  describe('/api/github/repos', () => {
    it('covers token vs org discovery, bad org rejection, errors, non-array, mapping, and catches', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      const okAuth = () => new Response(JSON.stringify({ user: { id: 'u1' } }), { status: 200 });

      fetchSpy.mockResolvedValueOnce(okAuth());
      expect((await postRepos(authReq('http://localhost/api/github/repos', undefined, 'bad'))).status).toBe(400);

      fetchSpy.mockResolvedValueOnce(okAuth());
      expect((await postRepos(authReq('http://localhost/api/github/repos', { org: '../evil' }))).status).toBe(400);

      fetchSpy.mockResolvedValueOnce(okAuth()).mockResolvedValueOnce(new Response(null, { status: 401 }));
      expect((await postRepos(authReq('http://localhost/api/github/repos', { token: 'bad' }))).status).toBe(401);

      fetchSpy.mockResolvedValueOnce(okAuth()).mockResolvedValueOnce(new Response(null, { status: 404 }));
      expect((await postRepos(authReq('http://localhost/api/github/repos', { org: 'ghost' }))).status).toBe(404);

      fetchSpy.mockResolvedValueOnce(okAuth()).mockResolvedValueOnce(new Response(null, { status: 500 }));
      expect((await postRepos(authReq('http://localhost/api/github/repos', { org: 'acme' }))).status).toBe(500);

      fetchSpy.mockResolvedValueOnce(okAuth()).mockResolvedValueOnce(new Response(JSON.stringify({ notArray: true }), { status: 200 }));
      const nonArr = await postRepos(authReq('http://localhost/api/github/repos', { org: 'acme' }));
      expect(await nonArr.json()).toEqual({ ok: true, repos: [] });

      fetchSpy.mockResolvedValueOnce(okAuth()).mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              full_name: 'acme/api',
              name: 'api',
              owner: { login: 'acme', avatar_url: 'https://a' },
              private: true,
              default_branch: 'develop',
              updated_at: '2026-12-01T00:00:00Z',
              description: 'Core API',
              html_url: 'https://github.com/acme/api',
            },
            { full_name: 'acme/web', private: false },
          ]),
          { status: 200 },
        ),
      );
      const ok = await postRepos(authReq('http://localhost/api/github/repos', { token: 'ghp_tok' }));
      const okData = await ok.json();
      expect(okData.repos).toHaveLength(2);
      expect(okData.repos[1].owner).toBe('acme');

      fetchSpy.mockResolvedValueOnce(okAuth()).mockRejectedValueOnce(new Error('timeout'));
      expect((await postRepos(authReq('http://localhost/api/github/repos', { org: 'acme' }))).status).toBe(500);
    });
  });

  describe('/api/github/user', () => {
    it('covers missing token, 401/503, orgs success & orgs catch, and outer catch', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch');
      const okAuth = () => new Response(JSON.stringify({ user: { id: 'u1' } }), { status: 200 });

      fetchSpy.mockResolvedValueOnce(okAuth());
      expect((await postUser(authReq('http://localhost/api/github/user', undefined, 'bad'))).status).toBe(400);

      fetchSpy.mockResolvedValueOnce(okAuth()).mockResolvedValueOnce(new Response(null, { status: 401 }));
      expect((await postUser(authReq('http://localhost/api/github/user', { token: 'bad' }))).status).toBe(401);

      fetchSpy.mockResolvedValueOnce(okAuth()).mockResolvedValueOnce(new Response(null, { status: 503 }));
      expect((await postUser(authReq('http://localhost/api/github/user', { token: 'tok' }))).status).toBe(503);

      fetchSpy
        .mockResolvedValueOnce(okAuth())
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              login: 'alice',
              name: 'Alice',
              avatar_url: 'https://a',
              html_url: 'https://github.com/alice',
              public_repos: 5,
              total_private_repos: 2,
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify([{ login: 'acme', avatar_url: 'https://o' }]), { status: 200 }),
        );
      const res1 = await postUser(authReq('http://localhost/api/github/user', { token: 'tok' }));
      expect((await res1.json()).user.orgs).toHaveLength(1);

      fetchSpy
        .mockResolvedValueOnce(okAuth())
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ login: 'bob', avatar_url: 'https://b', html_url: 'https://github.com/bob' }),
            { status: 200 },
          ),
        )
        .mockRejectedValueOnce(new Error('orgs fail'));
      const res2 = await postUser(authReq('http://localhost/api/github/user', { token: 'tok' }));
      expect((await res2.json()).user.orgs).toEqual([]);

      fetchSpy.mockResolvedValueOnce(okAuth()).mockRejectedValueOnce(new Error('boom'));
      expect((await postUser(authReq('http://localhost/api/github/user', { token: 'tok' }))).status).toBe(500);
    });
  });
});
