import 'reflect-metadata';
import { Controller, Get, Module } from '@nestjs/common';
import { APP_FILTER, NestFactory } from '@nestjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HttpException } from '@nestjs/common';
import { listGithubCommits } from '../programs/github-commits.js';
import { GithubOutageException, githubWaitSeconds } from './github-errors.js';
import { GithubOutageFilter } from './github-outage.filter.js';

const NOW = 1_800_000_000_000;
const wait = (h: Record<string, string>) => githubWaitSeconds(new Headers(h), NOW);

describe('FR-6.4 GitHub errors', () => {
  const github = vi.fn();
  beforeEach(() => { github.mockReset(); vi.stubGlobal('fetch', github); });
  afterEach(() => vi.unstubAllGlobals());

  it('works out how long to wait', () => {
    expect(wait({ 'retry-after': '90' })).toBe(90);
    expect(wait({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(NOW / 1000 + 600) })).toBe(600);
    expect(wait({ 'x-ratelimit-remaining': '12', 'x-ratelimit-reset': String(NOW / 1000 + 600) })).toBe(60);
    expect(wait({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1' })).toBe(1);
    expect(wait({ 'retry-after': '999999' })).toBe(3600);
    expect(wait({ 'retry-after': 'soon' })).toBe(60);
    expect(wait({})).toBe(60);
  });

  const list = () => listGithubCommits({ repo: 'acme/api', branch: 'main', page: 1, token: 't' });
  const answer = (body: unknown, status: number, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
  it.each([
    ['too many requests', answer({}, 429, { 'retry-after': '30' }), 503, 'GITHUB_RATE_LIMIT_OR_OUTAGE'],
    ['a used-up limit', answer({}, 403, { 'x-ratelimit-remaining': '0' }), 503, 'GITHUB_RATE_LIMIT_OR_OUTAGE'],
    ['a secondary limit told only by the message', answer({ message: 'You have exceeded a secondary rate limit' }, 403), 503, 'GITHUB_RATE_LIMIT_OR_OUTAGE'],
    ['an outage', answer({}, 502), 503, 'GITHUB_RATE_LIMIT_OR_OUTAGE'],
    ['a refused token', answer({}, 401), 422, 'GITHUB_AUTH_OR_PERMISSION_ERROR'],
    ['a token without access', answer({ message: 'Resource not accessible' }, 403), 422, 'GITHUB_AUTH_OR_PERMISSION_ERROR'],
    ['an unknown branch', answer({}, 404), 422, 'COMMIT_NOT_FOUND_OR_NOT_ANCESTOR'],
  ])('FR-6.2c: the commit list answers %s as FR-6.4 says', async (_name, res, status, code) => {
    github.mockResolvedValueOnce(res);
    const err = (await list().catch((e: unknown) => e)) as HttpException;
    expect([err.getStatus(), (err.getResponse() as { code: string }).code]).toEqual([status, code]);
  });

  it('answers a silent GitHub as an outage, and an empty repository with an empty list', async () => {
    github.mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(list()).rejects.toBeInstanceOf(GithubOutageException);
    github.mockResolvedValueOnce(answer({}, 409));
    expect((await list()).commits).toEqual([]);
  });

  it('sends Retry-After to the browser', async () => {
    @Controller()
    class Limited { @Get('limited') get() { throw new GithubOutageException(720); } }
    @Module({ controllers: [Limited], providers: [{ provide: APP_FILTER, useClass: GithubOutageFilter }] })
    class App {}
    vi.unstubAllGlobals();
    const app = await NestFactory.create(App, { logger: false });
    await app.listen(0, '127.0.0.1');
    const res = await fetch(`${await app.getUrl()}/limited`);
    expect([res.status, res.headers.get('retry-after')]).toEqual([503, '720']);
    expect((await res.json()).message).toContain('about 12 minutes');
    await app.close();
  });
});
