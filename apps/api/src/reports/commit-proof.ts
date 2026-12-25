import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { executeServerGithubCommitCheck } from '../crypto/github-verify.helper.js';

/** What GitHub confirmed about a commit, in the shape the remediation record keeps it. */
export interface CommitProof {
  repoName: string;
  commitSha: string;
  targetBranch: string;
  branchHeadSha: string | null;
  signatureVerified: boolean;
}

const refuse = (status: number, code: string, message: string) => new HttpException({ statusCode: status, code, message }, status);
const outage = () => refuse(HttpStatus.SERVICE_UNAVAILABLE, 'GITHUB_RATE_LIMIT_OR_OUTAGE', 'GitHub did not answer, or is limiting requests. The fix was not linked. Try again in a few minutes.');

/**
 * FR-6.2a and FR-6.2b: asks GitHub whether the commit exists and is on the release branch. Anything but a clear yes
 * throws one of the FR-6.4 errors, so no fix is stored. Call it outside a database transaction.
 */
export async function askAboutCommit(input: { repoName: string; commitSha: string; targetBranch?: string; token: string }) {
  if (!/^[0-9a-f]{40}$/i.test(input.commitSha)) throw new BadRequestException('Give the full 40-character commit id.');
  let found: Awaited<ReturnType<typeof executeServerGithubCommitCheck>>;
  try {
    found = await executeServerGithubCommitCheck({ repoName: input.repoName, commitSha: input.commitSha, targetBranch: input.targetBranch }, input.token);
  } catch (err: unknown) {
    if (err instanceof BadRequestException) throw err;
    const status = err instanceof HttpException ? err.getStatus() : 0;
    if (status === 401 || status === 403) throw refuse(HttpStatus.UNPROCESSABLE_ENTITY, 'GITHUB_AUTH_OR_PERMISSION_ERROR', 'GitHub did not accept the token. An owner can replace it in Settings.');
    if (status === 404 || status === 422) throw refuse(HttpStatus.UNPROCESSABLE_ENTITY, 'COMMIT_NOT_FOUND_OR_NOT_ANCESTOR', `GitHub does not have this commit in "${input.repoName}".`);
    throw outage();
  }
  const { data } = found;
  if (!found.verified || data.sha.toLowerCase() !== input.commitSha.toLowerCase()) {
    throw refuse(HttpStatus.UNPROCESSABLE_ENTITY, 'COMMIT_NOT_FOUND_OR_NOT_ANCESTOR', `GitHub could not confirm that this commit is on the branch "${data.targetBranch}". Merge it, or check the branch name.`);
  }
  return found;
}

/** The same question, answered in the shape a remediation record keeps. */
export async function proveCommit(input: Parameters<typeof askAboutCommit>[0]): Promise<CommitProof> {
  const { data } = await askAboutCommit(input);
  return { repoName: input.repoName, commitSha: data.sha.toLowerCase(), targetBranch: data.targetBranch, branchHeadSha: data.branchHeadSha, signatureVerified: data.gpgVerified };
}
