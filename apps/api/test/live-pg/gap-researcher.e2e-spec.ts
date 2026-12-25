/**
 * Gaps G-01, G-14, G-22, G-25 and G-27, over HTTP as the runtime role: an invited researcher joins a private
 * program, reports to it, answers, adds files, retests, withdraws and asks for public credit. A guest does the
 * same file steps with a signature. Every refusal that keeps other people out is checked too.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import * as openpgp from 'openpgp';
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildCanonicalGuestPopMessage, type GuestMutationAction } from '../../src/crypto/guest-signature.helper.js';
import { AuditService } from '../../src/audit/audit.service.js';
import { bootLiveApp, connectGithub, fakeStore, fakeGithub, seal, sessionFor, unseal, v6Pair, type Pair } from '../setup/live-app.js';
import { keyPacketFor } from '../setup/key-packet.js';

const ORG = randomUUID(), PROGRAM = randomUUID(), OWNER = randomUUID(), RES = randomUUID(), OTHER = randomUUID();

describe('Researcher with an account, and guest files (live)', () => {
  let app: NestExpressApplication, db: PrismaClient, base: string;
  let store: Awaited<ReturnType<typeof fakeStore>>;
  let github: Awaited<ReturnType<typeof fakeGithub>>;
  let owner = '', res = '', other = '', reportId = '';
  let recovery: Pair, ownerKey: Pair, resKey: Pair, guestKey: Pair;

  const http = () => request(base);
  const as = (t: request.Test, token: string) => t.set('Authorization', `Bearer ${token}`);
  const act = (id: string, body: object, token = res) => as(http().post(`/api/v1/hunter/reports/${id}/actions`), token).send(body);
  const version = async (id: string) => (await db.report.findUniqueOrThrow({ where: { id } })).stateVersion;
  const move = async (targetState: string, extra: object = {}) =>
    as(http().patch(`/api/v1/reports/${reportId}/state`), owner).send({ targetState, expectedStateVersion: await version(reportId), ...extra });

  beforeAll(async () => {
    store = await fakeStore();
    github = await fakeGithub();
    process.env.GITHUB_API_URL = github.url;
    ({ app, superDb: db, base } = await bootLiveApp());
    [recovery, ownerKey, resKey, guestKey] = await Promise.all(['Recovery', 'Owner', 'Researcher', 'Guest'].map(v6Pair));
    await db.organization.create({ data: { id: ORG, name: 'Private Co', slug: 'private-co', onboardingCompletedAt: new Date() } });
    await db.user.createMany({
      data: [
        { id: OWNER, email: 'owner@private.test', fullName: 'Olive Owner' },
        { id: RES, email: 'alex@research.test', fullName: 'Alex' },
        { id: OTHER, email: 'sam@research.test' },
      ],
    });
    await db.userKey.createMany({
      data: [
        { userId: OWNER, publicKeyArmor: ownerKey.armor, fingerprint: ownerKey.fingerprint },
        { userId: RES, publicKeyArmor: resKey.armor, fingerprint: resKey.fingerprint },
      ],
    });
    await db.userMembership.create({ data: { userId: OWNER, organizationId: ORG, role: 'ORG_OWNER', status: 'ACTIVE' } });
    await db.program.create({
      data: { id: PROGRAM, organizationId: ORG, name: 'Quiet program', slug: 'quiet', visibility: 'INVITE_ONLY', recoveryPublicKey: recovery.armor, policyMarkdown: 'p', inScopeAssets: ['app.private.test'] },
    });
    await db.programDefender.create({ data: { organizationId: ORG, programId: PROGRAM, userId: OWNER, role: 'LEAD_TRIAGER' } });
    [owner, res, other] = await Promise.all([OWNER, RES, OTHER].map((id) => sessionFor(db, id)));
  }, 60_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    store?.close();
    github?.close();
    delete process.env.GITHUB_API_URL;
    await app?.close();
    await db?.$disconnect();
  });

  const submit = async (token: string | null) => {
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const sess = await http().post('/api/v1/submission-sessions').set(headers).send({ organizationId: ORG, programId: PROGRAM, turnstileToken: 'ok' });
    if (sess.status !== 201) return sess;
    const { recipientSetVersion } = await db.program.findUniqueOrThrow({ where: { id: PROGRAM } });
    const payload = await seal('steps', recovery, ownerKey, resKey);
    const { parseOpenPgpV6EncryptedMessage } = await import('../../src/crypto/openpgp-envelope.helper.js');
    return http().post('/api/reports/submit').set(headers).send({
      organizationId: ORG, programId: PROGRAM, submissionSessionToken: sess.body.sessionToken, recipientSetVersion,
      operationalLabel: 'INJECTION_VULNERABILITY', assetScope: 'app.private.test',
      titleCiphertext: await seal('title', recovery, ownerKey, resKey), encryptedPayload: payload,
      payloadBodySha256: parseOpenPgpV6EncryptedMessage(payload).seipdv2BodySha256, hunterId: RES,
    });
  };

  it('G-27: only an invited researcher can see, join and report to a private program', async () => {
    expect((await as(http().get('/api/v1/hunter/programs/quiet'), res)).status).toBe(403);
    expect((await http().get('/api/v1/public/programs/quiet')).status).toBe(404);
    expect((await submit(res)).status).toBe(404);

    const sent = await as(http().post('/api/v1/invitations/send'), owner).set('x-organization-id', ORG).send({ email: 'Alex@research.test', role: 'RESEARCHER', programName: 'Quiet program', programSlug: 'quiet' });
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    expect(sent.body.directAccepted).toBe(false);
    const link = new URL(sent.body.onboardingUrl);
    expect(link.pathname).toBe('/programs/quiet/join');
    const token = link.searchParams.get('token')!;

    const seen = await http().post('/api/v1/invitations/lookup').send({ token });
    expect(seen.body).toMatchObject({ kind: 'RESEARCHER', programName: 'Quiet program', status: 'OPEN', role: null });
    expect((await as(http().post('/api/v1/invitations/accept'), other).send({ token })).status).toBe(403);
    expect((await as(http().post('/api/v1/invitations/accept'), res).send({ token })).status).toBe(200);
    expect((await as(http().post('/api/v1/invitations/accept'), res).send({ token })).status).toBe(409);
    expect((await http().post('/api/v1/invitations/lookup').send({ token: 'f'.repeat(48) })).status).toBe(404);

    const mine = await as(http().get('/api/v1/hunter/programs/quiet'), res);
    expect(mine.body).toMatchObject({ slug: 'quiet', visibility: 'INVITE_ONLY', inScope: ['app.private.test'], submissionsPaused: false });
    const keyring = await as(http().get('/api/v1/hunter/programs/quiet/keyring'), res);
    expect(keyring.status).toBe(200);
    expect(keyring.text).toContain('BEGIN PGP PUBLIC KEY BLOCK');
    expect((await as(http().get('/api/v1/hunter/programs/quiet/keyring'), other)).status).toBe(403);
    // Joining as a researcher gives no team access at all.
    expect((await as(http().get('/api/v1/reports'), res).set('x-organization-id', ORG)).status).toBe(403);

    const done = await submit(res);
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect((await submit(null)).status).toBe(404);
    reportId = (await db.report.findFirstOrThrow({ where: { hunterId: RES } })).id;
  });

  it('G-01: reads the own report, answers a question and moves it on; nobody else can', async () => {
    const own = await as(http().get(`/api/v1/hunter/reports/${reportId}`), res);
    expect(own.status).toBe(200);
    expect(await unseal(own.body.titleCiphertext, resKey)).toBe('title');
    expect((await as(http().get(`/api/v1/hunter/reports/${reportId}`), other)).status).toBe(404);
    expect((await http().get(`/api/v1/hunter/reports/${reportId}`)).status).toBe(401);

    expect((await move('TRIAGING')).status).toBe(200);
    expect((await move('NEED_MORE_INFO')).status).toBe(200);
    const body = { action: 'POST_COMMENT', stateVersion: await version(reportId), encryptedBody: await seal('It happens on 2.1', ownerKey, resKey) };
    expect((await act(reportId, { ...body, encryptedBody: 'plain words' })).status).toBe(400);
    expect((await act(reportId, body, other)).status).toBe(404);
    const answered = await act(reportId, body);
    expect(answered.body).toMatchObject({ state: 'TRIAGING' });
    expect((await act(reportId, body)).status).toBe(409); // stale version

    // An internal note never reaches the researcher.
    await db.discussionMessage.create({ data: { reportId, lane: 'REVIEWER_INTERNAL', senderActorType: 'DEFENDER', senderUserId: OWNER, encryptedBody: 'INTERNAL', bodySha256: '0'.repeat(64) } });
    const again = await as(http().get(`/api/v1/hunter/reports/${reportId}`), res);
    expect(again.body.messages).toHaveLength(1);
    expect(JSON.stringify(again.body)).not.toContain('INTERNAL');
  });

  it('G-30: both sides can load the keys to seal to, although the program is private', async () => {
    const team = await as(http().get(`/api/v1/reports/${reportId}/keyring`), owner).set('x-organization-id', ORG);
    expect(team.status).toBe(200);
    expect(team.text).toContain('recipient_set_version=');
    expect(team.text.split('BEGIN PGP PUBLIC KEY BLOCK')).toHaveLength(3); // recovery key and one defender
    expect((await as(http().get(`/api/v1/hunter/reports/${reportId}/keyring`), res)).text).toBe(team.text);
    expect((await http().get('/api/v1/programs/quiet/pgp-key.asc')).status).toBe(404);
    expect((await as(http().get(`/api/v1/hunter/reports/${reportId}/keyring`), other)).status).toBe(404);
    expect((await as(http().get(`/api/v1/reports/${reportId}/keyring`), res).set('x-organization-id', ORG)).status).toBe(403);
    expect((await as(http().get(`/api/v1/reports/${randomUUID()}/keyring`), owner).set('x-organization-id', ORG)).status).toBe(403);
    expect((await http().get(`/api/v1/reports/${reportId}/keyring`)).status).toBe(401);
    expect((await http().get(`/api/v1/reports/${reportId}/guest/keyring`).set('X-Guest-Token', 'a'.repeat(64))).status).toBeGreaterThanOrEqual(400);
  });

  it('G-14: a signed-in researcher adds a file that the team can open', async () => {
    const bytes = randomBytes(900);
    const sha = createHash('sha256').update(bytes).digest('hex');
    const url = `/api/v1/hunter/reports/${reportId}/attachments`;
    expect((await as(http().post(`${url}/reserve`), other).send({ exactCiphertextBytes: 900, ciphertextSha256: sha })).status).toBe(404);
    const slot = await as(http().post(`${url}/reserve`), res).send({ exactCiphertextBytes: 900, ciphertextSha256: sha });
    expect(slot.status, JSON.stringify(slot.body)).toBe(201);
    expect((await fetch(slot.body.uploadUrl, { method: 'PUT', body: bytes })).status).toBe(200);
    const commit = { reservationId: slot.body.reservationId, originalFilenameCiphertext: await seal('poc.png', ownerKey, resKey) };
    const missingOwn = await as(http().post(`${url}/commit`), res).send({ ...commit, encryptedFileKeyPacket: keyPacketFor(ownerKey.fingerprint) });
    expect(missingOwn.status).toBe(400);
    const ok = await as(http().post(`${url}/commit`), res).send({ ...commit, encryptedFileKeyPacket: keyPacketFor(ownerKey.fingerprint, resKey.fingerprint) });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);

    const team = await as(http().get(`/api/v1/reports/${reportId}/attachments`), owner);
    expect(team.status, JSON.stringify(team.body)).toBe(200);
    expect(Buffer.from(await (await fetch(team.body[0].downloadUrl)).arrayBuffer()).equals(bytes)).toBe(true);
    expect((await as(http().get(url), res)).body).toHaveLength(1);
    expect((await as(http().get(url), other)).status).toBe(404);
  });

  it('DEC-048: team files and the proof of a configuration never reach the researcher', async () => {
    const url = `/api/v1/reports/${reportId}/attachments`, hunterUrl = `/api/v1/hunter/reports/${reportId}/attachments`;
    const bytes = randomBytes(300), sha = createHash('sha256').update(bytes).digest('hex');
    let nameFor: Pair[] | null = null; // who the file name is sealed to, when a check needs it to be wrong
    const put = async (area: string | undefined, ...keys: string[]) => {
      const slot = await as(http().post(`${url}/reserve`), owner).send({ exactCiphertextBytes: 300, ciphertextSha256: sha, ...(area ? { area } : {}) });
      expect(slot.status, JSON.stringify(slot.body)).toBe(201);
      await fetch(slot.body.uploadUrl, { method: 'PUT', body: bytes });
      return as(http().post(`${url}/commit`), owner).send({ reservationId: slot.body.reservationId, originalFilenameCiphertext: await seal('f.txt', ...(nameFor ?? (area && area !== 'TEAM_SHARED' ? [ownerKey] : [ownerKey, resKey]))), encryptedFileKeyPacket: keyPacketFor(...keys) });
    };
    // Someone who only sent the report cannot name an area, and the server names no unknown one.
    expect((await as(http().post(`${hunterUrl}/reserve`), res).send({ exactCiphertextBytes: 300, ciphertextSha256: sha, area: 'TEAM_ONLY' })).status).toBe(400);
    expect((await as(http().post(`${url}/reserve`), owner).send({ exactCiphertextBytes: 300, ciphertextSha256: sha, area: 'RESEARCHER' })).status).toBe(400);
    // Sealed to the wrong people, it is refused.
    expect((await put('TEAM_ONLY', ownerKey.fingerprint, resKey.fingerprint)).status).toBe(400);
    expect((await put('FIX_PROOF', ownerKey.fingerprint, resKey.fingerprint)).status).toBe(400);
    expect((await put('TEAM_SHARED', ownerKey.fingerprint)).status).toBe(400);

    // Audit #184 F3: so is a name sealed to the wrong people.
    nameFor = [ownerKey, resKey];
    expect((await put('TEAM_ONLY', ownerKey.fingerprint)).status).toBe(400);
    nameFor = [ownerKey];
    expect((await put('TEAM_SHARED', ownerKey.fingerprint, resKey.fingerprint)).status).toBe(400);
    nameFor = null;

    const told = () => db.userNotification.count({ where: { userId: RES, eventType: 'FILE_ADDED' } });
    const before = await told();
    const only = await put('TEAM_ONLY', ownerKey.fingerprint);
    const proof = await put('FIX_PROOF', ownerKey.fingerprint);
    expect([only.status, proof.status]).toEqual([201, 201]);
    expect(await told()).toBe(before);
    const sent = await put(undefined, ownerKey.fingerprint, resKey.fingerprint);
    expect(sent.status, JSON.stringify(sent.body)).toBe(201);
    expect(await told()).toBe(before + 1);

    const hidden = [only.body.attachment.id, proof.body.attachment.id];
    const theirs = (await as(http().get(hunterUrl), res)).body;
    expect(theirs).toHaveLength(2);
    const seen = JSON.stringify([theirs, (await as(http().get(`/api/v1/hunter/reports/${reportId}`), res)).body]);
    for (const id of hidden) expect(seen).not.toContain(id);
    expect((await as(http().get(url), owner)).body).toHaveLength(4);

    // A configuration is only stored with proof that belongs to this report and no other fix.
    const saved = await version(reportId);
    await db.report.update({ where: { id: reportId }, data: { state: 'ACCEPTED' } });
    const config = await seal('deny all', ownerKey);
    const link = (body: object) => as(http().post(`/api/v1/reports/${reportId}/remediation`), owner).set('x-organization-id', ORG).send({ evidenceType: 'CONFIG_INFRASTRUCTURE', configHash: 'c'.repeat(64), configArtifactCiphertext: config, ...body });
    expect((await link({})).status).toBe(400);
    expect((await link({ proofAttachmentIds: [only.body.attachment.id] })).status).toBe(409);
    expect((await link({ proofAttachmentIds: [randomUUID()] })).status).toBe(409);
    expect(await db.remediationRecord.count({ where: { reportId } })).toBe(0);
    const linked = await link({ proofAttachmentIds: [proof.body.attachment.id] });
    expect(linked.status, JSON.stringify(linked.body)).toBe(201);
    expect((await db.attachment.findUniqueOrThrow({ where: { id: proof.body.attachment.id } })).remediationRecordId).toBe(linked.body.remediation.id);
    expect((await link({ proofAttachmentIds: [proof.body.attachment.id] })).status).toBe(409);

    // Re-sealing cannot hand them over either: the inventory says which files are the team's.
    const inventory = await as(http().get(`/api/v1/reports/${reportId}/rewrap-inventory`), owner).set('x-organization-id', ORG);
    expect(inventory.body.attachments.filter((a: any) => ['TEAM_ONLY', 'FIX_PROOF'].includes(a.area)).map((a: any) => a.id).sort()).toEqual([...hidden].sort());

    // Audit #184 F1: a request that calls the researcher's key a team key is refused, and nothing changes.
    const inv = inventory.body, both = await seal('again', ownerKey, resKey), team = await seal('again', ownerKey);
    const mine = { userId: OWNER, keyFingerprint: ownerKey.fingerprint, recipientLane: 'CLASS_C', wrappedSessionKey: 'PKESK_EMBEDDED_IN_MESSAGE' };
    const rewrap = (recipients: object[], leak: { file?: boolean; name?: boolean } = {}) =>
      as(http().post(`/api/v1/reports/${reportId}/rewrap`), owner).set('x-organization-id', ORG).send({
        targetRecipientSetVersion: inv.targetRecipientSetVersion, titleCiphertext: both, encryptedPayload: both, payloadBodySha256: 'e'.repeat(64), recipients,
        rewrappedMessages: inv.messages.map((m: any) => ({ id: m.id, encryptedBody: both, bodySha256: 'f'.repeat(64) })),
        rewrappedRemediations: inv.remediations.map((r: any) => ({ id: r.id, configArtifactCiphertext: team })),
        rewrappedJustifications: inv.justifications.map((j: any) => ({ id: j.id, justificationCiphertext: team })),
        rewrappedAttachments: inv.attachments.map((a: any) => {
          const kept = hidden.includes(a.id);
          return { id: a.id, originalFilenameCiphertext: kept && !leak.name ? team : both, encryptedFileKeyPacket: kept && !leak.file ? keyPacketFor(ownerKey.fingerprint) : keyPacketFor(ownerKey.fingerprint, resKey.fingerprint) };
        }),
      });
    const files = () => db.attachment.findMany({ where: { reportId }, orderBy: { id: 'asc' } }), untouched = await files();
    for (const forged of [{ ...mine, userId: null, keyFingerprint: resKey.fingerprint }, { ...mine, keyFingerprint: resKey.fingerprint }, { ...mine, userId: RES, keyFingerprint: resKey.fingerprint }]) {
      const refused = await rewrap([mine, forged], { file: true, name: true });
      expect(refused.status, JSON.stringify(refused.body)).toBe(400);
      expect(refused.body.message).toMatch(/not an active key/);
    }
    for (const leak of [{ file: true }, { name: true }]) expect((await rewrap([mine], leak)).status).toBe(400);
    expect(await files()).toEqual(untouched);
    const honest = await rewrap([mine]);
    expect(honest.status, JSON.stringify(honest.body)).toBe(200);

    // Audit #184 F2: five proof files at most, also over several requests and two at once; they leave with their configuration.
    await db.report.update({ where: { id: reportId }, data: { state: 'FIX_PROPOSED' } });
    const more = [];
    for (let i = 0; i < 6; i++) more.push((await put('FIX_PROOF', ownerKey.fingerprint)).body.attachment.id as string);
    const bound = async () => (await db.attachment.findMany({ where: { reportId, remediationRecordId: linked.body.remediation.id } })).map((a) => a.id).sort();
    expect((await link({ proofAttachmentIds: more.slice(0, 5) })).status).toBe(400);
    expect(await bound()).toEqual([proof.body.attachment.id]);
    const race = await Promise.all([link({ proofAttachmentIds: more.slice(0, 3) }), link({ proofAttachmentIds: more.slice(3, 6) })]);
    expect(race.filter((r) => r.status === 201)).toHaveLength(1);
    expect(await bound()).toHaveLength(4);
    const free = (await db.attachment.findMany({ where: { id: { in: more }, remediationRecordId: null } })).map((a) => a.id).sort();
    expect((await link({ configHash: 'd'.repeat(64), proofAttachmentIds: free })).status).toBe(201);
    expect(await bound()).toEqual(free);
    await connectGithub(db, ORG, 'private/app');
    expect((await link({ evidenceType: 'CODE_COMMIT', configHash: undefined, configArtifactCiphertext: undefined, commitSha: '1'.repeat(40), targetBranch: 'main' })).status).toBe(201);
    expect(await bound()).toEqual([]);
    expect(await db.attachment.count({ where: { reportId, area: 'FIX_PROOF' } })).toBe(7);

    // Audit #184 F4: a member who sent the report finds none of it in the workspace's history, and hears of no hidden file.
    await db.userMembership.create({ data: { userId: RES, organizationId: ORG, role: 'ORG_READONLY', status: 'ACTIVE' } });
    const history = async (token: string, query = '') => (await as(http().get(`/api/v1/audit/events?limit=100${query}`), token).set('x-organization-id', ORG)).body as any[];
    expect((await history(owner)).some((e) => e.reportId === reportId)).toBe(true);
    const theirHistory = await history(res);
    expect(theirHistory.length).toBeGreaterThan(0);
    expect(theirHistory.some((e) => e.reportId === reportId)).toBe(false);
    expect(await history(res, `&reportId=${reportId}`)).toEqual([]);
    const listen = async (token: string) => {
      const stop = new AbortController();
      const stream = await fetch(`${base}/api/v1/live?orgId=${ORG}`, { headers: { Authorization: `Bearer ${token}` }, signal: stop.signal });
      expect(stream.status).toBe(200);
      let text = '';
      void (async () => { for await (const part of stream.body!) text += Buffer.from(part).toString(); })().catch(() => undefined);
      await vi.waitFor(() => expect(text).toContain('ready'));
      return { heard: () => text.split('event: change').length - 1, stop: () => stop.abort() };
    };
    const [ownerLive, resLive] = [await listen(owner), await listen(res)];
    more.push((await put('TEAM_ONLY', ownerKey.fingerprint)).body.attachment.id);
    await vi.waitFor(() => expect(ownerLive.heard()).toBeGreaterThan(0));
    await new Promise((done) => setTimeout(done, 300));
    expect(resLive.heard()).toBe(0);
    more.push((await put('TEAM_SHARED', ownerKey.fingerprint, resKey.fingerprint)).body.attachment.id);
    await vi.waitFor(() => expect(resLive.heard()).toBeGreaterThan(0));
    ownerLive.stop(); resLive.stop();
    await db.userMembership.delete({ where: { organizationId_userId: { userId: RES, organizationId: ORG } } });

    // Leave the report as the next checks expect it.
    await db.organizationGithubConfig.deleteMany({ where: { organizationId: ORG } });
    await db.attachment.deleteMany({ where: { id: { in: [...hidden, ...more, sent.body.attachment.id] } } });
    await db.remediationRecord.deleteMany({ where: { reportId } });
    await db.report.update({ where: { id: reportId }, data: { state: 'TRIAGING', remediationAttemptNo: 0, stateVersion: saved } });
    expect(await version(reportId)).toBe(saved);
  });

  it('G-01 and G-25: retests the deployed fix, then asks for credit that only an admin can publish', async () => {
    expect((await move('ACCEPTED')).status).toBe(200);
    await connectGithub(db, ORG, 'private/app');
    const fix = (body: object) => as(http().post(`/api/v1/reports/${reportId}/remediation`), owner).set('x-organization-id', ORG).send(body);
    expect((await fix({ attemptNo: 1, commitSha: '1'.repeat(40), targetBranch: 'main' })).status).toBe(201);
    expect((await move('FIX_PROPOSED')).status).toBe(200);
    expect((await fix({ attemptNo: 1, status: 'DEPLOYED', commitSha: '1'.repeat(40), deploymentEnv: 'Production', deployedVersion: '2.2' })).status).toBe(201);
    const remediationRecordId = (await db.remediationRecord.findFirstOrThrow({ where: { reportId } })).id;
    expect((await move('RETEST_PENDING', { remediationRecordId })).status).toBe(200);

    const stateVersion = await version(reportId);
    expect((await act(reportId, { action: 'REQUEST_CREDIT', stateVersion, creditName: 'Alex R.' })).status).toBe(409);
    const verified = await act(reportId, { action: 'VERIFIED_RESEARCHER', stateVersion, remediationRecordId, encryptedBody: await seal('fixed', ownerKey, resKey) });
    expect(verified.body, JSON.stringify(verified.body)).toMatchObject({ state: 'VERIFIED_RESEARCHER' });

    const v = await version(reportId);
    expect((await act(reportId, { action: 'REQUEST_CREDIT', stateVersion: v, creditName: 'a\u202eb<' })).status).toBe(400);
    expect((await act(reportId, { action: 'REQUEST_CREDIT', stateVersion: v, creditName: 'Alex R.' })).status).toBe(200);
    expect((await http().get('/api/v1/public/programs/quiet/acknowledgments')).body).toEqual([]);
    expect((await as(http().post(`/api/v1/reports/${reportId}/credit`), res).send({ publish: true })).status).toBe(403);
    expect((await as(http().post(`/api/v1/reports/${reportId}/credit`), owner).send({ publish: true })).body).toMatchObject({ status: 'PUBLISHED' });
    expect(await db.userNotification.count({ where: { userId: RES, eventType: 'CREDIT_PUBLISHED' } })).toBe(1);
    // A private program thanks nobody in public; once public, the name appears and nothing else does.
    expect((await http().get('/api/v1/public/programs/quiet/acknowledgments')).body).toEqual([]);
    await db.program.update({ where: { id: PROGRAM }, data: { visibility: 'PUBLIC' } });
    const listed = (await http().get('/api/v1/public/programs/quiet/acknowledgments')).body;
    expect(listed).toEqual([{ name: 'Alex R.', acknowledgedAt: expect.any(String) }]);
  });

  it('G-22: history names the teammate for the team, and hides teammates from the researcher', async () => {
    const team = await as(http().get(`/api/v1/audit/events?reportId=${reportId}&limit=100`), owner).set('x-organization-id', ORG);
    expect(team.body.some((e: any) => e.actorName === 'Olive Owner')).toBe(true);
    expect(team.body.filter((e: any) => e.actorType === 'HUNTER').every((e: any) => e.actorName === null)).toBe(true);
    const own = await as(http().get(`/api/v1/hunter/reports/${reportId}`), res);
    expect(JSON.stringify(own.body)).not.toContain('Olive');
  });

  it('G-14: a guest adds a file with a signature over its hash; a forged or reused signature is refused', async () => {
    const id = randomUUID(), guestActorId = randomUUID(), token = randomBytes(32).toString('hex');
    const sealed = await seal('t', ownerKey, guestKey);
    await db.report.create({
      data: {
        id, organizationId: ORG, programId: PROGRAM, guestActorId, guestTokenHash: createHash('sha256').update(token).digest('hex'), guestPublicKey: guestKey.armor,
        state: 'TRIAGING', operationalLabel: 'DATA_EXFILTRATION', assetScope: 'a', titleCiphertext: sealed, encryptedPayload: sealed, payloadBodySha256: '1'.repeat(64),
      },
    });
    const proof = async (action: GuestMutationAction, payloadSha256: string, key = guestKey) => {
      const f = { stateVersion: 1, nonce: randomBytes(16).toString('hex'), issuedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 120_000).toISOString() };
      const text = buildCanonicalGuestPopMessage({ reportId: id, action, remediationRecordId: null, payloadSha256, ...f });
      const armored = String(await openpgp.sign({ message: await openpgp.createMessage({ text }), signingKeys: key.privateKey, detached: true, format: 'armored' }));
      return { f, sig: Buffer.from(armored).toString('base64') };
    };
    const url = `/api/v1/reports/${id}/guest/attachments`;
    const bytes = randomBytes(500), sha = createHash('sha256').update(bytes).digest('hex');
    const send = (path: string, sig: string, body: object, t = token) => http().post(`${url}/${path}`).set('x-guest-token', t).set('x-guest-signature', sig).send(body);

    const forged = await proof('RESERVE_ATTACHMENT', sha, resKey);
    expect((await send('reserve', forged.sig, { exactCiphertextBytes: 500, ciphertextSha256: sha, ...forged.f })).status).toBe(401);
    const good = await proof('RESERVE_ATTACHMENT', sha);
    const body = { exactCiphertextBytes: 500, ciphertextSha256: sha, ...good.f };
    expect((await send('reserve', good.sig, body, '0'.repeat(64))).status).toBeGreaterThanOrEqual(401);
    const slot = await send('reserve', good.sig, body);
    expect(slot.status, JSON.stringify(slot.body)).toBe(201);
    expect((await send('reserve', good.sig, body)).status).toBe(409);
    await fetch(slot.body.uploadUrl, { method: 'PUT', body: bytes });

    const parts = { reservationId: slot.body.reservationId, originalFilenameCiphertext: await seal('log.txt', ownerKey, guestKey), encryptedFileKeyPacket: keyPacketFor(ownerKey.fingerprint, guestKey.fingerprint) };
    const p = await proof('COMMIT_ATTACHMENT', createHash('sha256').update(`${parts.reservationId}\n${parts.originalFilenameCiphertext}\n${parts.encryptedFileKeyPacket}`).digest('hex'));
    // The signature covers the wrapped key too: swapping it after signing is refused.
    expect((await send('commit', p.sig, { ...parts, encryptedFileKeyPacket: keyPacketFor(guestKey.fingerprint), ...p.f })).status).toBe(401);
    const ok = await send('commit', p.sig, { ...parts, ...p.f });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect((await http().get(url).set('x-guest-token', token)).body).toHaveLength(1);
    expect((await http().get(url)).status).toBe(401);

    // G-30: a guest whose program went private afterwards can still seal an answer to the team.
    await db.program.update({ where: { id: PROGRAM }, data: { visibility: 'INVITE_ONLY' } });
    const ring = await http().get(`/api/v1/reports/${id}/guest/keyring`).set('x-guest-token', token);
    expect(ring.status).toBe(200);
    expect(ring.text).toContain('BEGIN PGP PUBLIC KEY BLOCK');
    expect((await http().get(`/api/v1/reports/${id}/guest/keyring`)).status).toBe(401);
  });

  it('G-31: every report is stored with its own number, also when several arrive at once', async () => {
    const row = () => ({ organizationId: ORG, programId: PROGRAM, state: 'NEW' as const, operationalLabel: 'INJECTION_VULNERABILITY' as const, assetScope: 'a', titleCiphertext: 't', encryptedPayload: 'p', payloadBodySha256: '1'.repeat(64) });
    const before = (await db.report.findMany({ where: { organizationId: ORG } })).map((r) => r.displayId);
    expect(before.every(Boolean)).toBe(true);
    const made = await Promise.all(Array.from({ length: 5 }, () => db.report.create({ data: row() })));
    const all = [...before, ...made.map((r) => r.displayId)];
    expect(new Set(all).size).toBe(all.length);
    const listed = (await as(http().get('/api/v1/reports?limit=100'), owner).set('x-organization-id', ORG)).body;
    expect(JSON.stringify(listed)).toContain(made[0].displayId);
    await db.report.deleteMany({ where: { id: { in: made.map((r) => r.id) } } });
  });

  it('keeps one valid audit chain through all of it', async () => {
    expect((await app.get(AuditService).verifyOrganizationChain(ORG, 'private-co')).valid).toBe(true);
  });
});
