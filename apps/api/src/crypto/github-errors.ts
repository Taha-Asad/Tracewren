import { HttpException, HttpStatus } from '@nestjs/common';

/** GitHub asks for at least a minute of quiet when it gives no time of its own. */
const DEFAULT_WAIT_SECONDS = 60;
const MAX_WAIT_SECONDS = 3600;

const refusal = (code: string, message: string) => new HttpException({ statusCode: HttpStatus.UNPROCESSABLE_ENTITY, code, message }, HttpStatus.UNPROCESSABLE_ENTITY);

/** FR-6.4 (1): GitHub is limiting requests or not answering. GithubOutageFilter sends the wait as Retry-After. */
export class GithubOutageException extends HttpException {
  constructor(readonly retryAfterSeconds = DEFAULT_WAIT_SECONDS) {
    const minutes = Math.ceil(retryAfterSeconds / 60);
    super(
      {
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: 'GITHUB_RATE_LIMIT_OR_OUTAGE',
        message: `GitHub did not answer, or is limiting requests. Try again in about ${minutes === 1 ? 'a minute' : `${minutes} minutes`}.`,
        retryAfterSeconds,
      },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}

/** FR-6.4 (2). It is a 422 because GitHub's own 401 must not look like this app's "signed out". */
export const githubTokenRefused = () => refusal('GITHUB_AUTH_OR_PERMISSION_ERROR', 'GitHub did not accept the saved token. An owner can replace it in Settings.');

/** FR-6.4 (3). */
export const commitNotFound = (message: string) => refusal('COMMIT_NOT_FOUND_OR_NOT_ANCESTOR', message);

/** GitHub sends 429 or 403 when it limits requests; for a 403 only the headers or the message tell. Reads the body of a 403. */
export async function isGithubRateLimit(res: Response): Promise<boolean> {
  if (res.status === 429) return true;
  if (res.status !== 403) return false;
  return res.headers.get('x-ratelimit-remaining') === '0' || res.headers.has('retry-after') || /rate limit/i.test(await res.text().catch(() => ''));
}

/** Seconds until GitHub takes requests again: its Retry-After, else the reset time of a used-up limit, else a minute. */
export function githubWaitSeconds(headers: Headers, now = Date.now()): number {
  const given = Number(headers.get('retry-after') ?? NaN);
  const reset = headers.get('x-ratelimit-remaining') === '0' ? Number(headers.get('x-ratelimit-reset') ?? NaN) - now / 1000 : NaN;
  const wait = Number.isFinite(given) ? given : reset;
  return Number.isFinite(wait) ? Math.min(Math.max(Math.ceil(wait), 1), MAX_WAIT_SECONDS) : DEFAULT_WAIT_SECONDS;
}

/** FR-6.4: the error for a failed GitHub answer. `missing` is what to say when GitHub does not have what was asked for. */
export async function githubFailure(res: Response, missing: string): Promise<HttpException> {
  if (await isGithubRateLimit(res)) return new GithubOutageException(githubWaitSeconds(res.headers));
  if (res.status === 401 || res.status === 403) return githubTokenRefused();
  if (res.status === 404 || res.status === 422) return commitNotFound(missing);
  return new GithubOutageException(githubWaitSeconds(res.headers));
}
