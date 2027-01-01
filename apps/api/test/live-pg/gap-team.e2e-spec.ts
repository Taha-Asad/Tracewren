/**
 * Team-side gaps over HTTP as the runtime role: invitations (G-02), researchers' and defenders' authenticator (G-03),
 * recovery codes (G-04), consent (G-05), inbox and its purge (G-06), commit list and GitHub access (G-07, G-08),
 * program editing (G-11), member roles (G-12), sessions (G-13), security.txt (G-17), unscored and unassigned
 * reports (G-18, G-19), paging and search (G-21), targets (G-23), the closure certificate (G-24), live updates (G-26).
 */
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { get } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as argon2 from 'argon2';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { generateTotpCode } from '../../src/auth/totp.util.js';
import { LifecycleCronService } from '../../src/cron/lifecycle-cron.service.js';
import { bootLiveApp, jsonServer, seal, sessionFor, v6Pair, type Pair } from '../setup/live-app.js';

const ORG = randomUUID(), ORG_B = randomUUID(), PROGRAM = randomUUID(), OWNER = randomUUID(), DEF = randomUUID(), REPORT = randomUUID();
const PASSWORD = 'Team-live-passphrase-2026';
const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const NEW_SECRET = 'KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU';

describe('Team gaps (live)', () => {
  let app: NestExpressApplication, db: PrismaClient, base: string;
  let github: Awaited<ReturnType<typeof jsonServer>>;
  let githubStatus = 200;
  const githubSeen: Array<{ path: string; auth: unknown }> = [];
  let owner = '', def = '';
  let recovery: Pair;
  const legalDir = mkdtempSync(join(tmpdir(), 'bbt-legal-'));

  const http = () => request(base);
  const as = (t: request.Test, token: string) => t.set('Authorization', `Bearer ${token}`).set('x-organization-id', ORG);
  const actions = async () => (await db.auditEvent.findMany({ where: { organizationId: ORG } })).map((e) => e.action);

  beforeAll(async () => {
    github = await jsonServer((url, headers) => {
      githubSeen.push({ path: url.pathname + url.search, auth: headers.authorization });
      if (githubStatus !== 200) return { status: githubStatus, body: { message: 'secret detail' } };
      const one = /\/commits\/([0-9a-f]{40})$/.exec(url.pathname)?.[1];
      if (one) return { body: { sha: one, commit: { message: 'Fix' } } };
      if (url.pathname.includes('/compare/')) return { body: { status: 'identical' } };
      if (url.pathname === '/user/repos') return { body: [{ full_name: 'team/web' }, { full_name: 'elsewhere/x' }] };
      const repo = /^\/repos\/([^/]+\/[^/]+)$/.exec(url.pathname)?.[1];
      if (repo) return repo === 'team/hidden' ? { status: 404, body: {} } : { body: { full_name: repo, default_branch: 'trunk' } };
      const n = url.searchParams.get('page') === '1' ? 30 : 2;
      return {
        body: Array.from({ length: n }, (_, i) => ({
          sha: String(i % 10).repeat(40),
          commit: { message: `Fix ${i}\n\nlong body that must not be returned`, author: { name: 'Dev', email: 'dev@secret.test', date: '2026-12-20T10:00:00Z' } },
        })),
      };
    });
    Object.assign(process.env, { GITHUB_API_URL: github.url, APP_URL: 'https://tracker.example', SECURITY_CONTACT_EMAIL: 'security@tracker.example', LEGAL_DIR: legalDir });
    ({ app, superDb: db, base } = await bootLiveApp());
    recovery = await v6Pair('Recovery');
    await db.organization.createMany({
      data: [
        { id: ORG, name: 'Team Co', slug: 'team-co', onboardingCompletedAt: new Date() },
        { id: ORG_B, name: 'Other Co', slug: 'other-co', onboardingCompletedAt: new Date() },
      ],
    });
    const passwordHash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
    await db.user.createMany({
      data: [
        { id: OWNER, email: 'owner@team.test', fullName: 'Olive', passwordHash },
        { id: DEF, email: 'dee@team.test', fullName: 'Dee', passwordHash },
      ],
    });
    await db.userMembership.createMany({
      data: [
        { userId: OWNER, organizationId: ORG, role: 'ORG_OWNER', status: 'ACTIVE' },
        { userId: DEF, organizationId: ORG, role: 'ORG_DEFENDER', status: 'ACTIVE' },
      ],
    });
    await db.program.create({ data: { id: PROGRAM, organizationId: ORG, name: 'Main', slug: 'team-main', visibility: 'PUBLIC', recoveryPublicKey: recovery.armor, policyMarkdown: 'p' } });
    await db.programDefender.createMany({
      data: [
        { organizationId: ORG, programId: PROGRAM, userId: OWNER, role: 'LEAD_TRIAGER' },
        { organizationId: ORG, programId: PROGRAM, userId: DEF, role: 'TRIAGER' },
      ],
    });
    const mk = (i: number) => ({
      organizationId: ORG, programId: PROGRAM, displayId: `TEAM-${i}`, operationalLabel: 'INJECTION_VULNERABILITY' as const, assetScope: i === 7 ? 'billing.team.test' : 'app.team.test',
      titleCiphertext: 'c', encryptedPayload: 'c', payloadBodySha256: 'a'.repeat(64), createdAt: new Date(Date.now() - i * 1000),
    });
    await db.report.createMany({ data: Array.from({ length: 25 }, (_, i) => mk(i + 1)) });
    await db.report.create({ data: { ...mk(0), id: REPORT, cvssScore: '9.1', cvssVector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N' } });
    [owner, def] = await Promise.all([OWNER, DEF].map((id) => sessionFor(db, id)));
  }, 60_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    github?.close();
    for (const k of ['GITHUB_API_URL', 'APP_URL', 'SECURITY_CONTACT_EMAIL', 'LEGAL_DIR']) delete process.env[k];
    await app?.close();
    await db?.$disconnect();
  });

  it('G-02: an invited teammate redeems the link once, with the invited address, and gets the stored role', async () => {
    const sent = await as(http().post('/api/v1/invitations/send'), owner).send({ email: 'new@team.test', role: 'REVIEWER', programName: 'Main', programSlug: 'team-main' });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const link = new URL(sent.body.onboardingUrl);
    expect([link.origin, link.pathname, [...link.searchParams.keys()]]).toEqual(['https://tracker.example', '/invite', ['token']]);
    const token = link.searchParams.get('token')!;
    expect(JSON.stringify(await db.notificationOutbox.findMany({ where: { organizationId: ORG } }))).not.toContain(token);
    expect((await as(http().post('/api/v1/invitations/send'), def).send({ email: 'x@team.test', role: 'TRIAGER', programName: 'Main' })).status).toBe(403);

    const joiner = randomUUID();
    await db.user.create({ data: { id: joiner, email: 'new@team.test' } });
    const session = await sessionFor(db, joiner);
    const before = (await db.program.findUniqueOrThrow({ where: { id: PROGRAM } })).recipientSetVersion;
    const auth = (t: request.Test) => t.set('Authorization', `Bearer ${session}`);
    const both = await Promise.all([1, 2].map(() => auth(http().post('/api/v1/invitations/accept')).send({ token })));
    expect(both.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect(await db.programDefender.findFirst({ where: { userId: joiner } })).toMatchObject({ role: 'REVIEWER', isActive: true });
    expect(await db.userMembership.findFirst({ where: { userId: joiner } })).toMatchObject({ role: 'ORG_DEFENDER', status: 'ACTIVE' });
    expect((await db.program.findUniqueOrThrow({ where: { id: PROGRAM } })).recipientSetVersion).toBe(before + 1);

    const old = await as(http().post('/api/v1/invitations/send'), owner).send({ email: 'late@team.test', role: 'TRIAGER', programName: 'Main' });
    await db.programInvitation.updateMany({ where: { inviteeEmail: 'late@team.test' }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await http().post('/api/v1/invitations/lookup').send({ token: old.body.inviteToken })).body.status).toBe('EXPIRED');
  });

  it('G-03, G-04: a defender enrols an authenticator, signs in with a recovery code once, and replaces a lost app', async () => {
    const enrol = await as(http().post('/api/auth/enroll-totp'), def).send({ totpSecret: SECRET, totpCode: generateTotpCode(SECRET) });
    expect(enrol.status, JSON.stringify(enrol.body)).toBeLessThan(300);
    const made = await as(http().post('/api/auth/recovery-codes'), def);
    expect(made.body.codes).toHaveLength(10);
    const stale = await sessionFor(db, DEF, false);
    expect((await as(http().post('/api/auth/recovery-codes'), stale)).status).toBe(403);
    expect(JSON.stringify(await db.userRecoveryCode.findMany({ where: { userId: DEF } }))).not.toContain(made.body.codes[0]);

    const login = (body: object, ip = '198.51.100.70') => http().post('/api/auth/login').set('X-Forwarded-For', ip).send({ email: 'dee@team.test', password: PASSWORD, ...body });
    expect((await login({})).body.token).toBeUndefined();
    const [code, second, third] = made.body.codes as string[];
    expect((await login({ recoveryCode: code })).status).toBe(200);
    expect((await login({ recoveryCode: code })).status).toBe(401);
    expect((await as(http().get('/api/auth/recovery-codes'), def)).body).toEqual({ total: 10, remaining: 9 });

    const swap = { password: PASSWORD, recoveryCode: second, totpSecret: NEW_SECRET, totpCode: generateTotpCode(NEW_SECRET) };
    expect((await as(http().post('/api/auth/mfa/replace'), def).send({ ...swap, password: 'wrong-password-123' })).status).toBe(401);
    const done = await as(http().post('/api/auth/mfa/replace'), def).send(swap);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.codes).toHaveLength(10);
    expect((await as(http().get('/api/auth/me'), stale)).status).toBe(401); // every other session ended
    expect((await login({ recoveryCode: third }, '198.51.100.71')).status).toBe(401); // old codes are void
    expect((await login({ recoveryCode: done.body.codes[0] }, '198.51.100.72')).status).toBe(200);
  });

  it('G-13: lists sessions, ends one, and never touches another person', async () => {
    const extra = await sessionFor(db, DEF);
    const list = (await as(http().get('/api/auth/sessions'), def)).body as Array<{ id: string; current: boolean }>;
    expect(list.filter((s) => s.current)).toHaveLength(1);
    expect(JSON.stringify(list)).not.toMatch(/token/i);
    const ownerSession = await db.session.findFirstOrThrow({ where: { userId: OWNER } });
    expect((await as(http().delete(`/api/auth/sessions/${ownerSession.id}`), def)).status).toBe(404);
    expect((await as(http().delete('/api/auth/sessions/others'), def)).body.ended).toBeGreaterThan(0);
    expect((await as(http().get('/api/auth/me'), extra)).status).toBe(401);
    expect((await as(http().get('/api/auth/me'), owner)).status).toBe(200);
  });

  it('G-05: sign-up asks for consent only once documents are published, and stores what was accepted', async () => {
    const key = await v6Pair('New researcher');
    const body = { email: 'consent@r.test', password: PASSWORD, publicKeyArmor: key.armor, fingerprint: key.fingerprint };
    const register = (extra: object) => http().post('/api/auth/register').set('X-Forwarded-For', '198.51.100.80').send({ ...body, ...extra });
    expect((await http().get('/api/v1/public/legal')).body).toEqual({ terms: null, privacy: null });
    expect((await http().get('/api/v1/public/legal/terms')).status).toBe(404);
    writeFileSync(join(legalDir, 'terms.md'), 'version: test-1\nTest terms.');
    writeFileSync(join(legalDir, 'privacy.md'), 'version: test-2\nTest privacy.');
    expect((await http().get('/api/v1/public/legal')).body).toEqual({ terms: 'test-1', privacy: 'test-2' });
    expect((await register({})).body).toMatchObject({ code: 'CONSENT_REQUIRED' });
    expect((await register({ acceptedTermsVersion: 'old', acceptedPrivacyVersion: 'test-2' })).status).toBe(400);
    expect((await register({ acceptedTermsVersion: 'test-1', acceptedPrivacyVersion: 'test-2' })).status).toBe(201);
    const user = await db.user.findUniqueOrThrow({ where: { email: 'consent@r.test' } });
    expect((await db.userConsent.findMany({ where: { userId: user.id } })).map((c) => `${c.document}:${c.version}`).sort()).toEqual(['PRIVACY:test-2', 'TERMS:test-1']);
    expect((await http().get('/api/v1/public/legal/..%2F..%2Fpackage')).status).toBe(404);
  });

  it('G-18, G-19, G-20, G-21: pages through the queue and searches it without inventing values', async () => {
    const page = async (qs: string) => (await as(http().get(`/api/v1/reports?${qs}`), def)).body;
    const first = await page('limit=10');
    const second = await page(`limit=10&cursor=${first.nextCursor}`);
    const third = await page(`limit=10&cursor=${second.nextCursor}`);
    const ids = [...first.items, ...second.items, ...third.items].map((r: any) => r.uuid);
    expect([first.total, new Set(ids).size, third.nextCursor]).toEqual([26, 26, null]);
    expect((await page('q=billing')).items).toHaveLength(1);
    expect((await as(http().get('/api/v1/reports?cursor=bad'), def)).status).toBe(400);
    const unscored = first.items.find((r: any) => r.uuid !== REPORT);
    expect(unscored).toMatchObject({ severity: null, cvss: null, assignedDefender: 'Unassigned' });
    expect(new Date(unscored.createdAt).toISOString()).toBe(unscored.createdAt);
  });

  it('G-07, G-08: a recipient lists commits with the stored token; others and changes are refused', async () => {
    const save = (token: string) => as(http().post(`/api/v1/organizations/${ORG}/github`), token).send({ connected: true, token: 'ghp_live_secret', selectedRepo: 'team/app', selectedBranch: 'main' });
    expect((await save(def)).status).toBe(403);
    expect((await save(owner)).status).toBeLessThan(300);
    const cfg = await as(http().get(`/api/v1/organizations/${ORG}/github`), def);
    expect(cfg.status).toBe(200);
    expect(JSON.stringify(cfg.body)).not.toContain('ghp_live_secret');

    const url = (qs = '') => `/api/v1/organizations/${ORG}/github/commits?reportId=${REPORT}${qs}`;
    expect((await as(http().get(url()), def)).status).toBe(403); // not a recipient of this report
    await db.reportRecipient.create({ data: { reportId: REPORT, userId: DEF, keyFingerprint: 'd'.repeat(64), recipientLane: 'CLASS_B', wrappedSessionKey: 'k' } });
    const list = await as(http().get(url()), def);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(list.body).toMatchObject({ repo: 'team/app', branch: 'main', page: 1, hasMore: true });
    expect(list.body.commits).toHaveLength(30);
    expect(list.body.commits[0]).toEqual({ sha: '0'.repeat(40), message: 'Fix 0', authorName: 'Dev', committedAt: '2026-12-20T10:00:00Z' });
    expect(githubSeen.at(-1)).toEqual({ path: '/repos/team/app/commits?sha=main&per_page=30&page=1', auth: 'Bearer ghp_live_secret' });
    expect((await as(http().get(url('&page=2')), def)).body.hasMore).toBe(false);
    expect((await as(http().get(url('&branch=../../x')), def)).status).toBe(400);
    githubStatus = 401;
    const bad = await as(http().get(url()), def);
    githubStatus = 429;
    const limited = await as(http().get(url()), def);
    githubStatus = 200;
    // FR-6.2c(5): the list fails with the FR-6.4 codes, and says how long to wait.
    expect([bad.status, bad.body.code, JSON.stringify(bad.body).includes('secret')]).toEqual([422, 'GITHUB_AUTH_OR_PERMISSION_ERROR', false]);
    expect([limited.status, limited.body.code, limited.headers['retry-after']]).toEqual([503, 'GITHUB_RATE_LIMIT_OR_OUTAGE', '60']);
  });

  it('DEC-047: a program names a repository of the connected account, and its fixes come from there only', async () => {
    const list = (token: string) => as(http().get(`/api/v1/organizations/${ORG}/github/repositories`), token);
    expect((await list(def)).status).toBe(403);
    const repos = await list(owner);
    expect(repos.body).toEqual({ connected: true, account: 'team', defaultRepository: 'team/app', repositories: ['team/app', 'team/web'] });

    const patch = (repository: string, token = owner) => as(http().patch(`/api/v1/programs/${PROGRAM}`), token).send({ repository });
    expect((await patch('team/web', def)).status).toBe(403);
    for (const bad of ['elsewhere/x', 'team/hidden', 'team']) expect((await patch(bad)).status, bad).toBe(422);
    const saved = await patch('team/web');
    expect([saved.status, saved.body.program?.repository]).toEqual([200, 'team/web']);
    expect(await db.program.findUniqueOrThrow({ where: { id: PROGRAM } })).toMatchObject({ githubRepo: 'team/web', githubBranch: 'trunk' });

    const url = `/api/v1/organizations/${ORG}/github`;
    expect((await as(http().get(`${url}/commits?reportId=${REPORT}`), def)).body).toMatchObject({ repo: 'team/web', branch: 'trunk' });
    const check = (body: object, token = def) => as(http().post(`${url}/verify-commit`), token).send({ reportId: REPORT, commitSha: 'b'.repeat(40), ...body });
    expect((await check({})).body).toMatchObject({ verified: true, data: { repoUrl: 'https://github.com/team/web', targetBranch: 'trunk' } });
    expect((await check({}, owner)).status).toBe(403); // the owner is not a recipient of this report
    for (const extra of [{ repoName: 'team/app' }, { githubToken: 'ghp_mine' }]) expect((await check(extra)).status).toBe(400);
    const forged = await as(http().post(`/api/v1/reports/${REPORT}/remediation`), owner).send({ attemptNo: 1, commitSha: 'b'.repeat(40), repoName: 'elsewhere/x' });
    expect(forged.status).toBe(400);

    const create = (body: object) => as(http().post('/api/v1/programs'), owner).send({ organizationId: ORG, name: 'Second', slug: 'team-second', inScope: ['x.team.test'], ...body });
    expect((await create({ repository: 'elsewhere/x' })).status).toBe(422);
    expect((await create({ repository: 'team/web' })).status).toBe(201);
    expect((await create({ slug: 'team-third' })).status).toBe(201);
    const made = await db.program.findMany({ where: { slug: { in: ['team-second', 'team-third'] } }, orderBy: { slug: 'asc' } });
    expect(made.map((p) => [p.githubRepo, p.githubBranch])).toEqual([['team/web', 'trunk'], ['team/app', 'main']]);
    // Where the code lives is for the team only.
    expect(JSON.stringify((await http().get('/api/v1/public/programs/team-main')).body)).not.toMatch(/team\/web|github/i);
  });

  it('G-11, G-23: an admin edits and pauses a program; the public page and the report form follow', async () => {
    const patch = (token: string, body: object) => as(http().patch(`/api/v1/programs/${PROGRAM}`), token).send(body);
    expect((await patch(def, { name: 'Nope' })).status).toBe(403);
    expect((await patch(await sessionFor(db, OWNER, false), { name: 'Nope' })).status).toBe(403);
    expect((await patch(owner, {})).status).toBe(400);
    expect((await patch(owner, { slug: 'moved' })).status).toBe(400);
    const saved = await patch(owner, { name: 'Main program', contactEmail: 'help@team.test', inScope: ['app.team.test'], paused: true });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const pub = (await http().get('/api/v1/public/programs/team-main')).body;
    expect(pub).toMatchObject({ name: 'Main program', contactEmail: 'help@team.test', submissionsPaused: true, targets: expect.any(Object) });
    const start = () => http().post('/api/v1/submission-sessions').send({ organizationId: ORG, programId: PROGRAM, turnstileToken: 'ok' });
    expect((await start()).body.message).toContain('SUBMISSIONS_PAUSED');
    expect((await patch(owner, { paused: false })).status).toBe(200);
    expect((await start()).status).toBe(201);
    expect(await actions()).toEqual(expect.arrayContaining(['PROGRAM_UPDATED', 'PROGRAM_PAUSED', 'PROGRAM_RESUMED']));
  });

  it('DEC-049: an admin sets the banner; the public, invited researchers and other companies see only what they may', async () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200 * 1024, 7)]);
    const path = `/api/v1/programs/${PROGRAM}/banner`, open = '/api/v1/public/programs/team-main/banner';
    const put = (token: string, body: Buffer = jpeg, org = ORG) => http().put(path).set('Authorization', `Bearer ${token}`).set('x-organization-id', org).set('Content-Type', 'image/jpeg').send(body);
    expect((await http().get(open)).status).toBe(404);
    expect((await http().get('/api/v1/public/programs/team-main')).body.banner).toBeNull();
    expect((await http().put(path).set('Content-Type', 'image/jpeg').send(jpeg)).status).toBe(401);
    expect((await put(def)).status).toBe(403);
    expect((await put(await sessionFor(db, OWNER, false))).status).toBe(403);
    expect((await put(owner, Buffer.from('<svg onload="x"/>'))).status).toBe(415);
    expect((await put(owner, Buffer.concat([jpeg, Buffer.alloc(320 * 1024)]))).status).toBe(413);

    // Somebody who runs another company cannot reach this program, whichever organization they name.
    const stranger = randomUUID();
    await db.user.create({ data: { id: stranger, email: 'sam@other.test', passwordHash: 'x' } });
    await db.userMembership.create({ data: { userId: stranger, organizationId: ORG_B, role: 'ORG_OWNER', status: 'ACTIVE' } });
    const other = await sessionFor(db, stranger);
    expect((await put(other, jpeg, ORG_B)).status).toBe(404);
    expect((await put(other)).status).toBe(403);
    expect(await db.programBanner.count()).toBe(0);

    const saved = await put(owner);
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const shown = (await http().get('/api/v1/public/programs/team-main')).body.banner as string;
    expect(shown).toBe(`${open}?v=${saved.body.bannerVersion}`);
    const seen = await http().get(shown).buffer(true);
    expect([seen.status, seen.headers['content-type'], seen.headers['x-content-type-options'], seen.headers['content-security-policy']]).toEqual([200, 'image/jpeg', 'nosniff', "default-src 'none'"]);
    expect(Buffer.compare(seen.body, jpeg)).toBe(0);
    expect((await as(http().get('/api/v1/programs'), owner)).body.find((x: { id: string }) => x.id === PROGRAM).bannerVersion).toBe(saved.body.bannerVersion);

    // Invitation only: closed to the public and to strangers, open to a researcher who was admitted.
    await db.program.update({ where: { id: PROGRAM }, data: { visibility: 'INVITE_ONLY' } });
    try {
      expect((await http().get(open)).status).toBe(404);
      const hunter = (token: string) => http().get('/api/v1/hunter/programs/team-main/banner').set('Authorization', `Bearer ${token}`);
      expect((await hunter(other)).status).toBe(403);
      await db.programResearcher.create({ data: { programId: PROGRAM, userId: stranger, organizationId: ORG } });
      const mine = await hunter(other);
      expect([mine.status, mine.headers['cache-control']]).toEqual([200, 'private, max-age=3600']);
      expect((await http().get(path).set('Authorization', `Bearer ${other}`).set('x-organization-id', ORG_B)).status).toBe(404);
    } finally {
      await db.program.update({ where: { id: PROGRAM }, data: { visibility: 'PUBLIC' } });
    }
    expect((await as(http().delete(path), def)).status).toBe(403);
    expect((await as(http().delete(path), owner)).body).toEqual({ success: true, bannerVersion: null });
    expect((await http().get(open)).status).toBe(404);
    expect(await actions()).toEqual(expect.arrayContaining(['PROGRAM_BANNER_SET', 'PROGRAM_BANNER_REMOVED']));
  });

  it('G-12: only the owner decides who is an administrator, and ownership cannot be moved', async () => {
    const row = await db.programDefender.findFirstOrThrow({ where: { userId: DEF } });
    const ownerRow = await db.programDefender.findFirstOrThrow({ where: { userId: OWNER } });
    const change = (token: string, id: string, body: object) => as(http().patch(`/api/v1/defenders/${id}/role`), token).send(body);
    const defNow = await sessionFor(db, DEF);
    expect((await change(defNow, row.id, { organizationRole: 'ORG_ADMIN' })).status).toBe(403);
    expect((await change(await sessionFor(db, OWNER, false), row.id, { programRole: 'REVIEWER' })).status).toBe(403);
    expect((await change(owner, row.id, { organizationRole: 'ORG_OWNER' })).status).toBe(400);
    expect((await change(owner, ownerRow.id, { organizationRole: 'ORG_DEFENDER' })).status).toBe(409);
    expect((await change(owner, row.id, { organizationRole: 'ORG_ADMIN', programRole: 'REVIEWER' })).status).toBe(200);
    // An administrator may set program roles, but not make or remove administrators.
    expect((await change(defNow, ownerRow.id, { organizationRole: 'ORG_ADMIN' })).status).toBe(403);
    expect((await change(defNow, row.id, { programRole: 'TRIAGER' })).status).toBe(200);
    expect(await actions()).toEqual(expect.arrayContaining(['MEMBER_ORG_ROLE_CHANGED', 'MEMBER_PROGRAM_ROLE_CHANGED']));
  });

  it('G-06, G-26: an assignment reaches the inbox and the open page; delete can be undone until the purge', async () => {
    const token = await sessionFor(db, DEF);
    const events: string[] = [];
    const stream = get(`${base}/api/v1/live?orgId=${ORG}`, { headers: { Authorization: `Bearer ${token}` } }, (res) => res.on('data', (d) => events.push(String(d))));
    await vi.waitFor(() => expect(events.join('')).toContain('event: ready'), 5000);
    expect((await http().get(`/api/v1/live?orgId=${ORG_B}`).set('Authorization', `Bearer ${token}`)).status).toBe(403);
    expect((await http().get(`/api/v1/live?orgId=${ORG}`)).status).toBe(401);

    const assign = await as(http().post(`/api/v1/reports/${REPORT}/assign`), owner).send({ defenderId: DEF });
    const viaPatch = assign.status === 404 ? await as(http().patch(`/api/v1/reports/${REPORT}/assign`), owner).send({ defenderId: DEF }) : assign;
    expect(viaPatch.status, JSON.stringify(viaPatch.body)).toBeLessThan(300);
    await vi.waitFor(() => expect(events.join('')).toContain(REPORT), 5000);
    stream.destroy();

    const box = async (which = 'inbox', t = token) => (await as(http().get(`/api/v1/notifications/inbox?orgId=${ORG}&box=${which}`), t)).body;
    const item = (await box()).items[0];
    expect((await box()).unread).toBeGreaterThan(0);
    const step = (action: string, t = token) => as(http().post(`/api/v1/notifications/inbox/${item.id}/${action}`), t);
    expect((await step('delete', owner)).status).toBe(404); // another person's inbox
    for (const a of ['read', 'archive']) expect((await step(a)).status, a).toBe(200);
    expect((await box('archive')).items.map((i: any) => i.id)).toContain(item.id);
    expect((await step('unarchive')).status).toBe(200);
    expect((await step('delete')).status).toBe(200);
    expect((await box()).items.map((i: any) => i.id)).not.toContain(item.id);
    expect((await step('restore')).status).toBe(200);
    expect((await step('delete')).status).toBe(200);

    const cron = app.get(LifecycleCronService);
    expect((await cron.run()).purged_notifications).toBe(0);
    // The run also deletes sign-ins that have run out by then, so these must outlast it.
    await db.session.updateMany({ where: { userId: { in: [OWNER, DEF] } }, data: { expiresAt: new Date(Date.now() + 48 * 3_600_000) } });
    const later = await cron.run({ now: () => new Date(Date.now() + 25 * 3_600_000) });
    expect(later.purged_notifications).toBe(1);
    expect((await step('restore')).status).toBe(404);
  });

  it('G-24: the closure certificate verifies offline, hides what was asked, and fails when changed', async () => {
    const notes = await seal('checked', recovery);
    const v = async () => (await db.report.findUniqueOrThrow({ where: { id: REPORT } })).stateVersion;
    const move = async (targetState: string, extra: object = {}) => {
      const r = await as(http().patch(`/api/v1/reports/${REPORT}/state`), owner).send({ targetState, expectedStateVersion: await v(), ...extra });
      expect(r.status, `${targetState} ${JSON.stringify(r.body)}`).toBe(200);
    };
    const fix = async (body: object) => expect((await as(http().post(`/api/v1/reports/${REPORT}/remediation`), owner).send(body)).status).toBe(201);
    const url = `/api/v1/audit/reports/${REPORT}/closure-export`;
    await move('TRIAGING');
    await move('ACCEPTED');
    expect((await as(http().get(url), owner)).status).toBe(409); // not closed yet
    await fix({ attemptNo: 1, commitSha: 'b'.repeat(40), targetBranch: 'main' });
    await move('FIX_PROPOSED');
    await fix({ attemptNo: 1, status: 'DEPLOYED', commitSha: 'b'.repeat(40), deploymentEnv: 'Production', deployedVersion: '3.0' });
    const linked = await db.remediationRecord.findFirstOrThrow({ where: { reportId: REPORT } });
    expect([linked.repoName, linked.targetBranch]).toEqual(['team/web', 'main']);
    const remediationRecordId = linked.id;
    await move('RETEST_PENDING', { remediationRecordId });
    await move('VERIFIED_INTERNAL', { remediationRecordId, verificationNotesCiphertext: notes, verifierAuthoredFix: false });

    const cert = await as(http().get(url), owner);
    expect(cert.status, JSON.stringify(cert.body)).toBe(200);
    expect(cert.body.export_payload.summary).toMatchObject({ terminal_state: 'VERIFIED_INTERNAL', commit_sha: 'b'.repeat(40), deployed_version: '3.0' });
    const text = JSON.stringify(cert.body);
    for (const hidden of [ORG, OWNER, DEF, 'BEGIN PGP']) expect(text).not.toContain(hidden);

    const keys = await http().get('/.well-known/checkpoint-keys.json');
    const keyRes = keys.status === 200 ? keys : await http().get('/api/v1/audit/checkpoint-keys');
    expect(keyRes.status, 'published checkpoint key').toBe(200);
    const dir = mkdtempSync(join(tmpdir(), 'bbt-cert-'));
    writeFileSync(join(dir, 'keys.json'), JSON.stringify(keyRes.body));
    const verify = (doc: unknown) => {
      writeFileSync(join(dir, 'c.json'), JSON.stringify(doc));
      try {
        return JSON.parse(execFileSync('node', ['scripts/verify-closure-export.mjs', join(dir, 'c.json'), join(dir, 'keys.json')], { encoding: 'utf8' }));
      } catch (e: any) {
        return JSON.parse(e.stdout);
      }
    };
    expect(verify(cert.body)).toMatchObject({ valid: true, fields: { asset_scope: 'VERIFIED', evidence: 'VERIFIED' } });
    const redacted = (await as(http().get(`${url}?redact=asset,commit`), owner)).body;
    expect(JSON.stringify(redacted)).not.toContain('app.team.test');
    expect(verify(redacted)).toMatchObject({ valid: true, fields: { asset_scope: 'COMMITMENT_VERIFIED_VALUE_REDACTED' } });
    const changed = structuredClone(cert.body);
    changed.export_payload.summary.cvss_score = '1.0';
    expect(verify(changed).valid).toBe(false);
    const cut = structuredClone(cert.body);
    cut.export_payload.report_chain.splice(1, 1);
    expect(verify(cut).valid).toBe(false);
  });

  it('G-17: serves its own security.txt from settings', async () => {
    const txt = await http().get('/.well-known/security.txt');
    expect(txt.status).toBe(200);
    expect(txt.text).toContain('Contact: mailto:security@tracker.example');
    expect(txt.text).not.toMatch(/caulvyn/i);
  });
});
