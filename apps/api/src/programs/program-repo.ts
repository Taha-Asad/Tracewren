import { BadGatewayException, ConflictException, HttpException, HttpStatus, UnprocessableEntityException } from '@nestjs/common';
import { decryptStoredGithubPat } from '../app-github.helper.js';
import type { PrismaService } from '../database/prisma.service.js';
import { githubApiBase } from './github-commits.js';

/** The GitHub account an owner connected in Settings. The token is decrypted here and never returned or logged. */
export interface GithubConnection {
  /** Owner part of the connected repository: the account every program repository must belong to. */
  account: string;
  repo: string;
  branch: string;
  token: string;
}
export interface ProgramRepo { repo: string; branch: string }

const REPO_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const PAGES = 3;
export const NOT_CONNECTED = 'Connect a GitHub account in Settings first. Fixes can only link commits from it.';

const clean = (name: string) => name.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
const ownerOf = (repo: string) => repo.split('/')[0].toLowerCase();

export async function loadGithubConnection(prisma: PrismaService, organizationId: string): Promise<GithubConnection | null> {
  const rows = await prisma.withTenantContext(
    organizationId,
    (tx) => tx.$queryRaw<Array<{ selected_repo: string | null; selected_branch: string | null }>>`
      SELECT selected_repo, selected_branch FROM bbt_core.organization_github_configs WHERE organization_id = ${organizationId}::uuid LIMIT 1`,
  );
  const repo = clean(rows?.[0]?.selected_repo ?? '');
  if (!REPO_RE.test(repo)) return null;
  const token = await decryptStoredGithubPat(prisma, organizationId);
  return token ? { account: repo.split('/')[0], repo, branch: rows[0].selected_branch?.trim() || 'main', token } : null;
}

function assertAccount(repo: string, connection: GithubConnection): void {
  if (ownerOf(repo) !== connection.account.toLowerCase()) {
    throw new UnprocessableEntityException(`"${repo}" does not belong to ${connection.account}, the GitHub account connected in Settings.`);
  }
}

async function ask(path: string, token: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${githubApiBase()}${path}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'BugBountyTracker-Verifier/1.0', Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new BadGatewayException('GitHub did not answer. Try again in a moment.');
  }
  if (res.status === 429 || (res.status === 403 && (res.headers.get('x-ratelimit-remaining') === '0' || res.headers.has('retry-after')))) {
    throw new HttpException('GitHub is limiting requests right now. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
  }
  // GitHub's own 401 must not look like this app's "signed out".
  if (res.status === 401 || res.status === 403) throw new ConflictException('GitHub did not accept the saved token. An owner can replace it in Settings.');
  return res;
}

/** Accepts a repository for a program only if it belongs to the connected account and its token can read it. */
export async function checkProgramRepo(name: string, connection: GithubConnection | null): Promise<ProgramRepo> {
  if (!connection) throw new ConflictException(NOT_CONNECTED);
  const wanted = clean(name);
  if (!REPO_RE.test(wanted) || wanted.includes('..')) throw new UnprocessableEntityException('Write the repository as owner/name.');
  assertAccount(wanted, connection);
  const res = await ask(`/repos/${wanted.split('/').map(encodeURIComponent).join('/')}`, connection.token);
  if (res.status === 404) throw new UnprocessableEntityException(`The connected GitHub token cannot see "${wanted}". Check the name, or give the token access to it.`);
  if (!res.ok) throw new BadGatewayException(`GitHub answered with an error (${res.status}).`);
  const found = (await res.json()) as { full_name?: string; default_branch?: string };
  const repo = found.full_name && REPO_RE.test(found.full_name) ? found.full_name : wanted;
  // GitHub follows renames and moves, so the answer can belong to somebody else.
  assertAccount(repo, connection);
  const branch = repo.toLowerCase() === connection.repo.toLowerCase() ? connection.branch : found.default_branch?.trim() || 'main';
  return { repo, branch };
}

/** The connected account's repositories that the token can read, most recently used first. */
export async function listAccountRepos(connection: GithubConnection): Promise<string[]> {
  const names = [connection.repo];
  for (let page = 1; page <= PAGES; page++) {
    const res = await ask(`/user/repos?per_page=100&sort=pushed&page=${page}`, connection.token);
    if (!res.ok) throw new BadGatewayException(`GitHub answered with an error (${res.status}).`);
    const rows = (await res.json()) as Array<{ full_name?: string }>;
    if (!Array.isArray(rows)) break;
    for (const { full_name: name } of rows) {
      if (name && ownerOf(name) === connection.account.toLowerCase() && !names.some((n) => n.toLowerCase() === name.toLowerCase())) names.push(name);
    }
    if (rows.length < 100) break;
  }
  return names;
}

/** Where a program's fixes are checked: its own repository, or the one in Settings until it has one. */
export function repoForFixes(program: { githubRepo?: string | null; githubBranch?: string | null } | null | undefined, connection: GithubConnection | null): ProgramRepo & { token: string } {
  if (!connection) throw new ConflictException(NOT_CONNECTED);
  if (!program?.githubRepo) return { repo: connection.repo, branch: connection.branch, token: connection.token };
  if (ownerOf(program.githubRepo) !== connection.account.toLowerCase()) {
    throw new ConflictException(`This program uses "${program.githubRepo}", but Settings is now connected to ${connection.account}. Choose the repository again under Programs.`);
  }
  return { repo: program.githubRepo, branch: program.githubBranch || 'main', token: connection.token };
}
