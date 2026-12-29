import { describe, expect, it, vi, afterEach } from 'vitest';
import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { loadCronSecret, signCronRequest, verifyCronRequest } from './cron-auth.js';
import { deleteClaimedObjects, type R2Claim } from './r2-deletion.js';
import { LifecycleCronController } from './lifecycle-cron.controller.js';
import type { LifecycleCronService } from './lifecycle-cron.service.js';

const SECRET = Buffer.from('a'.repeat(48));
const NOW = 1_800_000_000;

function headers(body = '', ts = String(NOW), secret: Buffer = SECRET) {
  return { timestampHeader: ts, signatureHeader: signCronRequest(secret, ts, body), rawBody: Buffer.from(body) };
}

describe('cron HMAC contract (Section 2.6)', () => {
  it('accepts a correctly signed request inside the window', () => {
    expect(() => verifyCronRequest({ secret: SECRET, nowSec: NOW, ...headers('{"run":1}') })).not.toThrow();
    expect(() => verifyCronRequest({ secret: SECRET, nowSec: NOW + 300, ...headers() })).not.toThrow();
  });

  it('rejects missing, malformed and out-of-window timestamps', () => {
    const h = headers();
    expect(() => verifyCronRequest({ secret: SECRET, nowSec: NOW, ...h, timestampHeader: undefined })).toThrow(UnauthorizedException);
    expect(() => verifyCronRequest({ secret: SECRET, nowSec: NOW, ...h, timestampHeader: ['1', '2'] })).toThrow(UnauthorizedException);
    expect(() => verifyCronRequest({ secret: SECRET, nowSec: NOW, ...headers('', '17e8') })).toThrow(UnauthorizedException);
    expect(() => verifyCronRequest({ secret: SECRET, nowSec: NOW + 301, ...h })).toThrow(/replay window/);
    expect(() => verifyCronRequest({ secret: SECRET, nowSec: NOW - 301, ...h })).toThrow(/replay window/);
  });

  it('rejects a wrong secret, a tampered body, a re-signed timestamp and malformed signatures', () => {
    const other = Buffer.from('b'.repeat(48));
    expect(() => verifyCronRequest({ secret: SECRET, nowSec: NOW, ...headers('', String(NOW), other) })).toThrow(/Invalid/);
    const signed = headers('{"a":1}');
    expect(() => verifyCronRequest({ secret: SECRET, nowSec: NOW, ...signed, rawBody: Buffer.from('{"a":2}') })).toThrow(/Invalid/);
    expect(() =>
      verifyCronRequest({ secret: SECRET, nowSec: NOW, ...signed, timestampHeader: String(NOW + 1) }),
    ).toThrow(/Invalid/);
    for (const bad of ['', 'sha256=', `sha256=${'g'.repeat(64)}`, `sha1=${'a'.repeat(64)}`, `SHA256=${'a'.repeat(64)}`, `Bearer ${'a'.repeat(64)}`]) {
      expect(() => verifyCronRequest({ secret: SECRET, nowSec: NOW, ...signed, signatureHeader: bad })).toThrow(UnauthorizedException);
    }
  });

  it('fails closed when the secret is unset or shorter than 32 bytes', () => {
    expect(() => loadCronSecret({})).toThrow(ServiceUnavailableException);
    expect(() => loadCronSecret({ CRON_HMAC_SECRET: 'short' })).toThrow(ServiceUnavailableException);
    expect(loadCronSecret({ CRON_HMAC_SECRET: 'x'.repeat(32) }).length).toBe(32);
  });
});

describe('LifecycleCronController', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('authenticates before running the scheduler', async () => {
    vi.stubEnv('CRON_HMAC_SECRET', SECRET.toString());
    const run = vi.fn().mockResolvedValue({ status: 'ok' });
    const controller = new LifecycleCronController({ run } as unknown as LifecycleCronService);
    const req = { rawBody: Buffer.from('') } as never;

    await expect(controller.evaluate(req, undefined, undefined)).rejects.toThrow(UnauthorizedException);
    await expect(controller.evaluate(req, String(Math.floor(Date.now() / 1000)), `sha256=${'0'.repeat(64)}`)).rejects.toThrow(
      UnauthorizedException,
    );
    expect(run).not.toHaveBeenCalled();

    const ts = String(Math.floor(Date.now() / 1000));
    await expect(controller.evaluate(req, ts, signCronRequest(SECRET, ts, ''))).resolves.toEqual({ status: 'ok' });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('refuses to run when the secret is not configured', async () => {
    vi.stubEnv('CRON_HMAC_SECRET', '');
    const run = vi.fn();
    const controller = new LifecycleCronController({ run } as unknown as LifecycleCronService);
    const ts = String(Math.floor(Date.now() / 1000));
    await expect(controller.evaluate({ rawBody: Buffer.from('') } as never, ts, signCronRequest('', ts, ''))).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(run).not.toHaveBeenCalled();
  });
});

const R2_CONFIG = {
  endpoint: 'https://r2.example.test',
  bucket: 'bucket',
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: 'secret',
  region: 'auto',
};

function claims(n: number): R2Claim[] {
  return Array.from({ length: n }, (_, i) => ({
    reservation_id: `res-${i}`,
    claim_id: `claim-${i}`,
    organization_id: 'org-1',
    r2_object_key: `org-1/report/${i}.bin`,
    exact_ciphertext_bytes: 100,
  }));
}

describe('Phase 2 R2 deletion', () => {
  it('treats 204, 200 and 404 as deleted and errors, 5xx and throws as failures', async () => {
    const statuses = [204, 404, 200, 500, 403];
    let i = 0;
    const fetchImpl = vi.fn(async (_url: string, init: { method: string }) => {
      expect(init.method).toBe('DELETE');
      const status = statuses[i++];
      if (status === 403) throw new Error('network');
      return { status };
    });
    const res = await deleteClaimedObjects({ claims: claims(5), elapsedMs: () => 0, fetchImpl, config: R2_CONFIG });
    expect(res.map((r) => r.deleted)).toEqual([true, true, true, false, false]);
    expect(res.map((r) => r.claim_id)).toEqual(['claim-0', 'claim-1', 'claim-2', 'claim-3', 'claim-4']);
    expect(fetchImpl.mock.calls[0][0]).toContain('X-Amz-Signature=');
  });

  it('starts no request after the 11 s cutoff and reports those claims as failed', async () => {
    const fetchImpl = vi.fn();
    const res = await deleteClaimedObjects({ claims: claims(3), elapsedMs: () => 11_000, fetchImpl, config: R2_CONFIG });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(res.every((r) => !r.deleted)).toBe(true);
  });

  it('aborts a request that exceeds the 1 s per-request timeout', async () => {
    const fetchImpl = vi.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise<{ status: number }>((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(init.signal.reason));
        }),
    );
    const started = Date.now();
    const res = await deleteClaimedObjects({ claims: claims(1), elapsedMs: () => 0, fetchImpl, config: R2_CONFIG });
    expect(res[0].deleted).toBe(false);
    expect(Date.now() - started).toBeLessThan(2_500);
  });

  it('never runs more than 5 requests at once', async () => {
    let active = 0;
    let peak = 0;
    const fetchImpl = vi.fn(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return { status: 204 };
    });
    const res = await deleteClaimedObjects({ claims: claims(10), elapsedMs: () => 0, fetchImpl, config: R2_CONFIG });
    expect(peak).toBe(5);
    expect(res.every((r) => r.deleted)).toBe(true);
  });

  it('marks every claim failed without calling R2 when storage is not configured', async () => {
    vi.stubEnv('R2_BUCKET', '');
    const fetchImpl = vi.fn();
    const res = await deleteClaimedObjects({ claims: claims(2), elapsedMs: () => 0, fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(res.every((r) => !r.deleted)).toBe(true);
    vi.unstubAllEnvs();
  });
});
