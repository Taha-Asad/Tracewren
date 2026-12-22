import { BadGatewayException, BadRequestException, HttpException, HttpStatus } from '@nestjs/common';

export const COMMITS_PER_PAGE = 30;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const BRANCH_RE = /^(?!\/)(?!.*(?:\.\.|\/\/))[A-Za-z0-9._/-]{1,128}(?<!\/)$/;

/** GITHUB_API_URL exists for GitHub Enterprise and for tests against a local stand-in. */
export const githubApiBase = () => (process.env.GITHUB_API_URL?.trim() || 'https://api.github.com').replace(/\/+$/, '');

/** FR-6.2c: one page of commits, reduced to the four fields the picker needs. */
export async function listGithubCommits(input: { repo: string; branch: string; page: number; token: string }) {
  const repo = input.repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '');
  if (!REPO_RE.test(repo) || repo.includes('..')) throw new BadRequestException("The repository must look like 'owner/name'.");
  if (!BRANCH_RE.test(input.branch)) throw new BadRequestException('That branch name is not valid.');
  const page = Math.min(Math.max(Math.trunc(input.page) || 1, 1), 50);
  const [owner, name] = repo.split('/').map(encodeURIComponent);
  const url = `${githubApiBase()}/repos/${owner}/${name}/commits?sha=${encodeURIComponent(input.branch)}&per_page=${COMMITS_PER_PAGE}&page=${page}`;

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'BugBountyTracker-Verifier/1.0', Authorization: `Bearer ${input.token}` },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new BadGatewayException('GitHub did not answer. Try again in a moment.');
  }
  if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')) {
    throw new HttpException('GitHub is limiting requests right now. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
  }
  // GitHub's own 401 must not look like this app's "signed out".
  if (res.status === 401 || res.status === 403) throw new HttpException('GitHub did not accept the saved token. An owner can replace it in Settings.', HttpStatus.CONFLICT);
  if (res.status === 404) throw new HttpException('The repository or branch was not found on GitHub.', HttpStatus.UNPROCESSABLE_ENTITY);
  if (res.status === 409) return { repo, branch: input.branch, page, hasMore: false, commits: [] };
  if (!res.ok) throw new BadGatewayException(`GitHub answered with an error (${res.status}).`);

  const rows = (await res.json()) as Array<{ sha?: string; commit?: { message?: string; author?: { name?: string; date?: string } } }>;
  const commits = (Array.isArray(rows) ? rows : [])
    .filter((c) => /^[0-9a-f]{40}$/i.test(c.sha ?? ''))
    .map((c) => ({
      sha: c.sha!,
      message: (c.commit?.message ?? '').split('\n', 1)[0].slice(0, 200),
      authorName: c.commit?.author?.name ?? 'Unknown',
      committedAt: c.commit?.author?.date ?? null,
    }));
  return { repo, branch: input.branch, page, hasMore: rows.length === COMMITS_PER_PAGE, commits };
}
