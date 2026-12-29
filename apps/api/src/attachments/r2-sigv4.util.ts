import { ServiceUnavailableException } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';

export interface R2PresignConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
}

function sha256Hex(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function loadR2ConfigFromEnv(): R2PresignConfig {
  const bucket = process.env.R2_BUCKET?.trim() || '';
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() || '';
  const accountId = process.env.R2_ACCOUNT_ID?.trim() || '';
  const explicitEndpoint = process.env.R2_ENDPOINT?.trim() || '';
  const endpoint = explicitEndpoint || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');
  const region = process.env.R2_REGION?.trim() || 'auto';

  if (!bucket || !accessKeyId || !secretAccessKey || !endpoint) {
    throw new ServiceUnavailableException(
      'Cloudflare R2 storage is not configured (set R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_ACCOUNT_ID or R2_ENDPOINT).',
    );
  }
  return { endpoint: endpoint.replace(/\/+$/, ''), bucket, accessKeyId, secretAccessKey, region };
}

function buildSigV4PresignedUrl(params: {
  method: 'PUT' | 'GET' | 'HEAD' | 'DELETE';
  config: R2PresignConfig;
  objectKey: string;
  expiresSeconds: number;
  signedExtraHeaders?: Record<string, string>;
  now?: Date;
}): string {
  const now = params.now ?? new Date();
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const amzDate = iso.slice(0, 15) + 'Z';
  const dateStamp = iso.slice(0, 8);

  const parsedEndpoint = new URL(params.config.endpoint);
  const host = parsedEndpoint.host;
  const keySegments = params.objectKey.replace(/^\/+/, '').split('/').map(encodeRfc3986).join('/');
  const canonicalUri = `/${encodeRfc3986(params.config.bucket)}/${keySegments}`;

  const headersMap: Record<string, string> = { host };
  for (const [k, v] of Object.entries(params.signedExtraHeaders ?? {})) {
    headersMap[k.toLowerCase()] = v.trim();
  }
  const sortedHeaderKeys = Object.keys(headersMap).sort();
  const signedHeaders = sortedHeaderKeys.join(';');
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headersMap[k]}\n`).join('');

  const credentialScope = `${dateStamp}/${params.config.region}/s3/aws4_request`;
  const queryParams: Record<string, string> = {
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${params.config.accessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(Math.max(60, Math.min(3600, Math.floor(params.expiresSeconds)))),
    'X-Amz-SignedHeaders': signedHeaders,
  };

  const canonicalQueryString = Object.keys(queryParams)
    .sort()
    .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(queryParams[k])}`)
    .join('&');

  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.config.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.config.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = hmacSha256(kSigning, stringToSign).toString('hex');

  return `${params.config.endpoint}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
}

/**
 * Presigns a create-once R2 PUT URL. R2 evaluates If-None-Match atomically for PutObject;
 * signing it prevents a bearer URL from overwriting a previously uploaded ciphertext.
 */
export function presignR2PutUrl(params: {
  objectKey: string;
  exactContentLength: number;
  expiresSeconds?: number;
  config?: R2PresignConfig;
  now?: Date;
}): string {
  const config = params.config ?? loadR2ConfigFromEnv();
  return buildSigV4PresignedUrl({
    method: 'PUT',
    config,
    objectKey: params.objectKey,
    expiresSeconds: params.expiresSeconds ?? 900,
    signedExtraHeaders: {
      'content-length': String(params.exactContentLength),
      'content-type': 'application/octet-stream',
      'if-none-match': '*',
    },
    now: params.now,
  });
}

/**
 * Presigns a short-lived R2 DELETE URL for the lifecycle scheduler (FR-5.4 Phase 2).
 */
export function presignR2DeleteUrl(params: {
  objectKey: string;
  expiresSeconds?: number;
  config?: R2PresignConfig;
  now?: Date;
}): string {
  const config = params.config ?? loadR2ConfigFromEnv();
  return buildSigV4PresignedUrl({
    method: 'DELETE',
    config,
    objectKey: params.objectKey,
    expiresSeconds: params.expiresSeconds ?? 60,
    now: params.now,
  });
}

/**
 * Presigns a short-lived Cloudflare R2 GET URL for authorized report recipients (FR-3.5c).
 */
export function presignR2GetUrl(params: {
  objectKey: string;
  expiresSeconds?: number;
  config?: R2PresignConfig;
  now?: Date;
}): string {
  const config = params.config ?? loadR2ConfigFromEnv();
  return buildSigV4PresignedUrl({
    method: 'GET',
    config,
    objectKey: params.objectKey,
    expiresSeconds: params.expiresSeconds ?? 300,
    now: params.now,
  });
}

/**
 * Presigns a short-lived Cloudflare R2 HEAD URL used by the API to verify object
 * existence and exact uploaded byte size before committing an attachment (FR-3.5b).
 */
export function presignR2HeadUrl(params: {
  objectKey: string;
  expiresSeconds?: number;
  config?: R2PresignConfig;
  now?: Date;
}): string {
  const config = params.config ?? loadR2ConfigFromEnv();
  return buildSigV4PresignedUrl({
    method: 'HEAD',
    config,
    objectKey: params.objectKey,
    expiresSeconds: params.expiresSeconds ?? 120,
    now: params.now,
  });
}

/**
 * Verifies via signed R2 HEAD that the reserved object actually exists in R2 and
 * matches `expectedBytes` before binding the UploadReservation (FR-3.5b).
 */
export async function verifyR2ObjectUploaded(params: {
  objectKey: string;
  expectedBytes: number;
  config?: R2PresignConfig;
}): Promise<void> {
  const headUrl = presignR2HeadUrl({
    objectKey: params.objectKey,
    expiresSeconds: 120,
    config: params.config,
  });
  let res: Response;
  try {
    res = await fetch(headUrl, { method: 'HEAD' });
  } catch (err: unknown) {
    throw new ServiceUnavailableException(
      `Could not reach R2 storage to verify uploaded attachment: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!res.ok) {
    throw new ServiceUnavailableException(
      `R2 object verification failed (HTTP ${res.status}): ciphertext must be uploaded to R2 before commit.`,
    );
  }
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader === null || contentLengthHeader.trim() === '') {
    throw new ServiceUnavailableException(
      'R2 object verification failed: HEAD response omitted Content-Length header (fail-closed).',
    );
  }
  const actualBytes = Number(contentLengthHeader);
  if (!Number.isFinite(actualBytes) || actualBytes !== params.expectedBytes) {
    throw new ServiceUnavailableException(
      `R2 object size mismatch: expected ${params.expectedBytes} bytes, found ${contentLengthHeader}.`,
    );
  }
}
