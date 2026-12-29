import { presignR2DeleteUrl, loadR2ConfigFromEnv, type R2PresignConfig } from '../attachments/r2-sigv4.util.js';

/** One reservation claimed by Phase 1, as returned by fn_cron_evaluate_overdue_deadlines. */
export interface R2Claim {
  reservation_id: string;
  claim_id: string;
  organization_id: string;
  r2_object_key: string;
  exact_ciphertext_bytes: number;
}

export interface R2DeletionResult {
  reservation_id: string;
  claim_id: string;
  deleted: boolean;
}

export const R2_REQUEST_TIMEOUT_MS = 1_000;
export const R2_INVOCATION_CUTOFF_MS = 11_000;
export const R2_CONCURRENCY = 5;

export type FetchLike = (url: string, init: { method: string; signal: AbortSignal }) => Promise<{ status: number }>;

/**
 * Phase 2 (FR-5.4): delete claimed objects outside any DB transaction, concurrency 5, each request
 * bounded by 1 s and by the invocation-wide cutoff at t = 11 s. 204/200 and 404 both confirm the
 * object is gone; anything else (error, 5xx, timeout, cutoff, R2 not configured) is a failure that
 * Phase 3 records as DELETE_FAILED without crediting bytes.
 */
export async function deleteClaimedObjects(params: {
  claims: R2Claim[];
  elapsedMs: () => number;
  fetchImpl?: FetchLike;
  config?: R2PresignConfig;
}): Promise<R2DeletionResult[]> {
  const fetchImpl: FetchLike = params.fetchImpl ?? ((url, init) => fetch(url, init));
  let config: R2PresignConfig | null = params.config ?? null;
  if (!config) {
    try {
      config = loadR2ConfigFromEnv();
    } catch {
      config = null;
    }
  }

  const results: R2DeletionResult[] = params.claims.map((c) => ({
    reservation_id: c.reservation_id,
    claim_id: c.claim_id,
    deleted: false,
  }));
  if (!config) return results;
  const r2 = config;

  let next = 0;
  const worker = async () => {
    while (next < params.claims.length) {
      const index = next++;
      const remaining = R2_INVOCATION_CUTOFF_MS - params.elapsedMs();
      if (remaining <= 0) continue; // unstarted at the cutoff: stays a failure
      const claim = params.claims[index];
      try {
        const signal = AbortSignal.any([AbortSignal.timeout(R2_REQUEST_TIMEOUT_MS), AbortSignal.timeout(remaining)]);
        const url = presignR2DeleteUrl({ objectKey: claim.r2_object_key, config: r2 });
        const res = await fetchImpl(url, { method: 'DELETE', signal });
        results[index].deleted = res.status === 204 || res.status === 200 || res.status === 404;
      } catch {
        results[index].deleted = false;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(R2_CONCURRENCY, params.claims.length) }, worker));
  return results;
}
