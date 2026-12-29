import { BadRequestException } from '@nestjs/common';
import { commitNotFound } from '../crypto/github-errors.js';
import { executeServerGithubCommitCheck } from '../crypto/github-verify.helper.js';

/** What GitHub confirmed about a commit, in the shape the remediation record keeps it. */
export interface CommitProof {
  repoName: string;
  commitSha: string;
  targetBranch: string;
  branchHeadSha: string | null;
  signatureVerified: boolean;
}

/**
 * FR-6.2a and FR-6.2b: asks GitHub whether the commit exists and is on the release branch. Anything but a clear yes
 * throws one of the FR-6.4 errors, so no fix is stored. Call it outside a database transaction.
 */
export async function askAboutCommit(input: { repoName: string; commitSha: string; targetBranch?: string; token: string }) {
  if (!/^[0-9a-f]{40}$/i.test(input.commitSha)) throw new BadRequestException('Give the full 40-character commit id.');
  const found = await executeServerGithubCommitCheck({ repoName: input.repoName, commitSha: input.commitSha, targetBranch: input.targetBranch }, input.token);
  const { data } = found;
  if (!found.verified || data.sha.toLowerCase() !== input.commitSha.toLowerCase()) {
    throw commitNotFound(`GitHub could not confirm that this commit is on the branch "${data.targetBranch}". Merge it, or check the branch name.`);
  }
  return found;
}

/** The same question, answered in the shape a remediation record keeps. */
export async function proveCommit(input: Parameters<typeof askAboutCommit>[0]): Promise<CommitProof> {
  const { data } = await askAboutCommit(input);
  return { repoName: input.repoName, commitSha: data.sha.toLowerCase(), targetBranch: data.targetBranch, branchHeadSha: data.branchHeadSha, signatureVerified: data.gpgVerified };
}
