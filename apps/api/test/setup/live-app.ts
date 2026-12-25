/** Shared pieces of the live PostgreSQL suites: the real app as the runtime role, v6 keys, and a local file store. */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes, createHash } from 'node:crypto';
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PrismaClient } from '@prisma/client';
import * as openpgp from 'openpgp';
import { vi } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { encryptGithubPat } from '../../src/crypto/secret-envelope.util.js';
import { computeOpenPgpV6FingerprintFromArmor } from '../../src/keys/keys.service.js';

export const V6 = { v6Keys: true, aeadProtect: true } as const;
export type Pair = { publicKey: openpgp.PublicKey; privateKey: openpgp.PrivateKey; armor: string; fingerprint: string };

function localUrl(name: string): string {
  const url = process.env[name] ?? '';
  if (!url) throw new Error(`${name} must be set (run via test/live-pg/run-live-pg.sh).`);
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing non-local database host');
  return url;
}

export async function v6Pair(name: string): Promise<Pair> {
  const k = await openpgp.generateKey({ type: 'curve25519', userIDs: [{ name }], format: 'object', config: V6 });
  const armor = k.publicKey.armor();
  return { publicKey: k.publicKey, privateKey: k.privateKey, armor, fingerprint: computeOpenPgpV6FingerprintFromArmor(armor) };
}

export const seal = async (text: string, ...to: Pair[]) =>
  String(await openpgp.encrypt({ message: await openpgp.createMessage({ text }), encryptionKeys: to.map((k) => k.publicKey), config: V6 }));

export async function unseal(armored: string, key: Pair): Promise<string> {
  const out = await openpgp.decrypt({ message: await openpgp.readMessage({ armoredMessage: armored }), decryptionKeys: key.privateKey });
  return String(out.data);
}

/** Boots the app exactly like main.ts does, connected as bbt_live_app. Call before any env is read. */
export async function bootLiveApp(): Promise<{ app: NestExpressApplication; superDb: PrismaClient; base: string }> {
  process.env.DATABASE_URL = localUrl('LIVE_PG_APP_URL');
  process.env.DIRECT_DATABASE_URL = process.env.DATABASE_URL;
  process.env.TOTP_ENCRYPTION_KEY ??= Buffer.alloc(32, 5).toString('base64');
  process.env.TURNSTILE_SECRET_KEY = 'live-test-turnstile-secret';
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : (input?.url ?? String(input));
    if (url.includes('turnstile/v0/siteverify')) return new Response(JSON.stringify({ success: true }), { status: 200 });
    if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error(`Blocked outside request to ${new URL(url).hostname}`);
    return realFetch(input, init);
  });
  const superDb = new PrismaClient({ datasources: { db: { url: localUrl('LIVE_PG_SUPER_URL') } } });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
  app.set('trust proxy', 1);
  app.setGlobalPrefix('api', { exclude: ['.well-known/(.*)'] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: false } }));
  await app.listen(0, '127.0.0.1');
  return { app, superDb, base: `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}` };
}

/** A signed-in session with a fresh authenticator check. Password and TOTP login are tested on their own. */
export async function sessionFor(superDb: PrismaClient, userId: string, stepUp = true): Promise<string> {
  const token = randomBytes(32).toString('hex');
  await superDb.session.create({
    data: {
      userId,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 3_600_000),
      mfaVerifiedAt: stepUp ? new Date() : null,
    },
  });
  return token;
}

const listen = (server: Server) =>
  new Promise<string>((done) => server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));

/** The smallest S3 stand-in: PUT stores bytes once, HEAD tells the size, GET returns them. */
export async function fakeStore() {
  const objects = new Map<string, Buffer>();
  const server = createServer((req, res) => {
    const key = (req.url ?? '').split('?')[0];
    if (req.method === 'PUT') {
      const parts: Buffer[] = [];
      req.on('data', (d) => parts.push(d)).on('end', () => {
        if (objects.has(key)) return res.writeHead(412).end();
        objects.set(key, Buffer.concat(parts));
        res.writeHead(200).end();
      });
      return;
    }
    const body = objects.get(key);
    if (!body) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  const url = await listen(server);
  Object.assign(process.env, { R2_ENDPOINT: url, R2_BUCKET: 'live', R2_ACCESS_KEY_ID: 'k', R2_SECRET_ACCESS_KEY: 's' });
  return { objects, close: () => server.close() };
}

export async function jsonServer(handler: (url: URL, headers: Record<string, unknown>) => { status?: number; body: unknown }) {
  const server = createServer((req, res) => {
    const out = handler(new URL(req.url ?? '/', 'http://local'), req.headers);
    res.writeHead(out.status ?? 200, { 'Content-Type': 'application/json' }).end(JSON.stringify(out.body));
  });
  return { url: await listen(server), close: () => server.close() };
}

/** GitHub for the commit check: every commit exists on every branch, except the one made of f's. */
export function fakeGithub() {
  return jsonServer((url) => {
    const sha = /\/commits\/([0-9a-f]{40})$/.exec(url.pathname)?.[1];
    if (sha) return sha === 'f'.repeat(40) ? { status: 404, body: { message: 'Not Found' } } : { body: { sha, commit: { message: 'Fix', verification: { verified: false } } } };
    const repo = /^\/repos\/([^/]+\/[^/]+)$/.exec(url.pathname)?.[1];
    if (repo) return { body: { full_name: repo, default_branch: 'main' } };
    return { body: { status: 'ahead', ahead_by: 1, behind_by: 0, total_commits: 1, commits: [{ sha: 'e'.repeat(40) }] } };
  });
}

/** Saves a GitHub connection as Settings does. The connection form and its step-up are tested on their own. */
export async function connectGithub(superDb: PrismaClient, organizationId: string, selectedRepo: string): Promise<void> {
  await superDb.organizationGithubConfig.create({ data: { organizationId, selectedRepo, tokenCipher: encryptGithubPat('ghp_live_secret') } });
}
