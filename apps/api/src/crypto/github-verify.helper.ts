import { githubApiBase } from '../programs/github-commits.js';
import { BadRequestException } from '@nestjs/common';
import { githubFailure, GithubOutageException } from './github-errors.js';

const REPO_SLUG_REGEX = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const COMMIT_SHA_REGEX = /^[0-9a-fA-F]{6,40}$/;
const BRANCH_NAME_REGEX = /^[A-Za-z0-9._/-]{1,128}$/;

export interface VerifyGithubCommitInput {
  repoName?: string;
  commitSha?: string;
  targetBranch?: string;
}

/**
 * Executes server-side GitHub REST API v3 commit + branch ancestry verification (SRS FR-6.2a/b)
 * using the organization's decrypted AES-256-GCM PAT.
 */
export async function executeServerGithubCommitCheck(
  input: VerifyGithubCommitInput,
  storedPat: string | null,
) {
  const cleanRepo = (input.repoName || '')
    .trim()
    .replace(/^https?:\/\/github\.com\//, '')
    .replace(/\.git$/, '');
  if (!REPO_SLUG_REGEX.test(cleanRepo) || cleanRepo.includes('..')) {
    throw new BadRequestException("Invalid repository format. Expected format: 'owner/repo'.");
  }

  const cleanSha = (input.commitSha || '').trim();
  if (!COMMIT_SHA_REGEX.test(cleanSha)) {
    throw new BadRequestException('Invalid commit SHA. Expected 6 to 40 hex characters.');
  }

  const cleanBranch = (input.targetBranch || 'main').trim() || 'main';
  if (
    !BRANCH_NAME_REGEX.test(cleanBranch) ||
    cleanBranch.includes('..') ||
    cleanBranch.includes('//') ||
    cleanBranch.startsWith('/') ||
    cleanBranch.endsWith('/')
  ) {
    throw new BadRequestException('Invalid target branch name.');
  }

  const [owner, repoSegment] = cleanRepo.split('/');
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github.v3+json',
    'User-Agent': 'BugBountyTracker-Verifier/1.0',
  };
  if (storedPat) {
    headers.Authorization = `Bearer ${storedPat}`;
  }

  const ask = async (url: string) => {
    try {
      return await fetch(url, { headers, signal: AbortSignal.timeout(10000) });
    } catch {
      throw new GithubOutageException();
    }
  };

  const commitUrl = `${githubApiBase()}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoSegment)}/commits/${encodeURIComponent(cleanSha)}`;
  const commitRes = await ask(commitUrl);

  if (!commitRes.ok) throw await githubFailure(commitRes, `GitHub does not have this commit in "${cleanRepo}".`);

  const commitData: any = await commitRes.json();
  const resolvedSha = typeof commitData?.sha === 'string' && commitData.sha.length > 0 ? commitData.sha : cleanSha;

  let comparisonStatus = 'unverified_branch';
  let aheadBy = 0;
  let behindBy = 0;
  let isMergedIntoTargetBranch = false;
  let branchHeadSha: string | null = null;

  const encodedBranch = cleanBranch.split('/').map(encodeURIComponent).join('/');
  const compareUrl = `${githubApiBase()}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoSegment)}/compare/${encodeURIComponent(resolvedSha)}...${encodedBranch}`;
  const compareRes = await ask(compareUrl);
  if (compareRes.ok) {
    const compareData: any = await compareRes.json().catch(() => ({ status: 'unverified_branch' }));
    comparisonStatus = compareData.status || 'unverified_branch';
    aheadBy = compareData.ahead_by || 0;
    behindBy = compareData.behind_by || 0;
    isMergedIntoTargetBranch = comparisonStatus === 'identical' || comparisonStatus === 'ahead';
    // The newest commit GitHub lists is the branch tip, unless the list was cut short.
    const listed: Array<{ sha?: string }> = Array.isArray(compareData.commits) ? compareData.commits : [];
    if (comparisonStatus === 'identical') branchHeadSha = resolvedSha;
    else if (listed.length > 0 && listed.length === compareData.total_commits) branchHeadSha = listed[listed.length - 1].sha ?? null;
  } else {
    // A limit or a refused token is not the same as "not on the branch".
    throw await githubFailure(compareRes, `GitHub could not find the branch "${cleanBranch}" in "${cleanRepo}". Check the branch name.`);
  }

  return {
    verified: isMergedIntoTargetBranch,
    data: {
      sha: resolvedSha,
      shortSha: resolvedSha.slice(0, 7),
      authorName: commitData.commit?.author?.name || commitData.author?.login || 'Unknown Author',
      authorEmail: commitData.commit?.author?.email || 'unknown@github.com',
      authorLogin: commitData.author?.login || null,
      authorAvatar: commitData.author?.avatar_url || null,
      message: commitData.commit?.message || 'No commit message provided.',
      committedAt: commitData.commit?.author?.date || new Date().toISOString(),
      gpgVerified: Boolean(commitData.commit?.verification?.verified),
      gpgReason: commitData.commit?.verification?.reason || 'unsigned',
      gpgSignature: commitData.commit?.verification?.signature || null,
      htmlUrl: commitData.html_url || `https://github.com/${cleanRepo}/commit/${resolvedSha}`,
      repoUrl: `https://github.com/${cleanRepo}`,
      comparisonStatus,
      isMergedIntoTargetBranch,
      aheadBy,
      behindBy,
      targetBranch: cleanBranch,
      branchHeadSha,
      verifiedAt: new Date().toISOString(),
    },
  };
}
