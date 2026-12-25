/**
 * Live core loop (Week-7 gate) over HTTP as the runtime role under FORCE RLS: a defender triages,
 * accepts, proposes and deploys a fix, requests a retest, sees the retest fail, deploys a second
 * attempt and closes it as VERIFIED_INTERNAL. Every step is the real Nest app connected as
 * `bbt_live_app`; the audit chain is verified at the end. Run by test/live-pg/run-live-pg.sh.
 * Guest intake and guest retest actions are covered by guest-actions.e2e-spec.ts.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import * as argon2 from 'argon2';
import * as openpgp from 'openpgp';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../../src/app.module.js';
import { AuditService } from '../../src/audit/audit.service.js';
import { fakeGithub } from '../setup/live-app.js';

const APP_URL = process.env.LIVE_PG_APP_URL || '';
const SUPER_URL = process.env.LIVE_PG_SUPER_URL || '';

function assertLocal(url: string, name: string): void {
  if (!url) throw new Error(`${name} must be set (run via test/live-pg/run-live-pg.sh).`);
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing non-local database host');
}

const ORG = '00000000-0000-4000-8000-e0e0e0000001';
const PROGRAM = '00000000-0000-4000-8000-e0e0e0000002';
const OWNER = '00000000-0000-4000-8000-e0e0e0000003';
const REPORT = '00000000-0000-4000-8000-e0e0e0000004';
const PASSWORD = 'Core-loop-passphrase-2026!';

describe('Live core loop: triage -> fix -> retest failed -> second fix -> verified (FORCE RLS)', () => {
  let app: NestExpressApplication;
  let superDb: PrismaClient;
  let token: string;
  let notes: string;
  let github: Awaited<ReturnType<typeof fakeGithub>>;

  const api = () => request(app.getHttpServer());
  const authed = <T extends request.Test>(req: T) => req.set('Authorization', `Bearer ${token}`).set('x-organization-id', ORG);

  async function stateVersion(): Promise<number> {
    return (await superDb.report.findUniqueOrThrow({ where: { id: REPORT } })).stateVersion;
  }

  async function transition(targetState: string, extra: Record<string, unknown> = {}) {
    return api().patch(`/api/v1/reports/${REPORT}/state`).set('Authorization', `Bearer ${token}`).send({
      targetState,
      expectedStateVersion: await stateVersion(),
      ...extra,
    });
  }

  const remediation = (body: Record<string, unknown>) => authed(api().post(`/api/v1/reports/${REPORT}/remediation`)).send(body);

  /** FR-6.1a: propose attempt N on the ACCEPTED report, then move it to FIX_PROPOSED. */
  async function propose(attemptNo: number) {
    const unknown = await remediation({ attemptNo, commitSha: 'f'.repeat(40), targetBranch: 'main', repoName: 'core/loop' });
    expect([unknown.status, unknown.body.code]).toEqual([422, 'COMMIT_NOT_FOUND_OR_NOT_ANCESTOR']);
    expect((await superDb.report.findUniqueOrThrow({ where: { id: REPORT } })).state).toBe('ACCEPTED');
    const res = await remediation({ attemptNo, commitSha: String(attemptNo).repeat(40), targetBranch: 'main', repoName: 'core/loop', remediationNotesCiphertext: notes });
    expect(res.status).toBe(201);
    expect((await transition('FIX_PROPOSED')).status).toBe(200);
    // FR-6.2: calling the server directly cannot swap in a commit GitHub does not have.
    expect((await remediation({ attemptNo, commitSha: 'f'.repeat(40), targetBranch: 'main', repoName: 'core/loop' })).status).toBe(422);
    return res.body.remediation.id as string;
  }

  /** FR-6.1b: record where the active attempt is deployed. */
  async function deploy(attemptNo: number) {
    const res = await remediation({ attemptNo, status: 'DEPLOYED', commitSha: String(attemptNo).repeat(40), deploymentEnv: 'Staging', deployedVersion: `1.0.${attemptNo}` });
    expect(res.status).toBe(201);
    const rem = await superDb.remediationRecord.findFirstOrThrow({ where: { reportId: REPORT, attemptNo } });
    expect(rem.status).toBe('DEPLOYED');
    expect(rem.deployedAt).not.toBeNull();
    return rem.id;
  }

  beforeAll(async () => {
    assertLocal(APP_URL, 'LIVE_PG_APP_URL');
    assertLocal(SUPER_URL, 'LIVE_PG_SUPER_URL');
    process.env.DATABASE_URL = APP_URL;
    process.env.DIRECT_DATABASE_URL = APP_URL;
    github = await fakeGithub();
    process.env.GITHUB_API_URL = github.url;
    process.env.TOTP_ENCRYPTION_KEY ??= Buffer.alloc(32, 5).toString('base64');

    const { publicKey } = await openpgp.generateKey({
      type: 'curve25519',
      userIDs: [{ name: 'Program keyring' }],
      format: 'object',
      config: { v6Keys: true, aeadProtect: true },
    });
    notes = String(
      await openpgp.encrypt({
        message: await openpgp.createMessage({ text: 'Replayed the PoC against 1.0.2; request now returns 403.' }),
        encryptionKeys: publicKey,
        config: { v6Keys: true, aeadProtect: true },
      }),
    );

    superDb = new PrismaClient({ datasources: { db: { url: SUPER_URL } } });
    await superDb.organization.create({ data: { id: ORG, name: 'Core Loop', slug: 'core-loop', onboardingCompletedAt: new Date() } });
    await superDb.user.create({
      data: { id: OWNER, email: 'owner@core-loop.test', passwordHash: await argon2.hash(PASSWORD, { type: argon2.argon2id }) },
    });
    await superDb.userMembership.create({ data: { userId: OWNER, organizationId: ORG, role: 'ORG_OWNER', status: 'ACTIVE' } });
    await superDb.program.create({
      data: { id: PROGRAM, organizationId: ORG, name: 'Core', slug: 'core-loop-prog', recoveryPublicKey: publicKey.armor(), policyMarkdown: 'p' },
    });
    await superDb.report.create({
      data: {
        id: REPORT,
        organizationId: ORG,
        programId: PROGRAM,
        displayId: 'CORE-1',
        state: 'NEW',
        operationalLabel: 'INJECTION_VULNERABILITY',
        assetScope: 'api.core-loop.test',
        cvssScore: '9.1',
        titleCiphertext: '-----BEGIN PGP MESSAGE-----\nt\n-----END PGP MESSAGE-----',
        encryptedPayload: '-----BEGIN PGP MESSAGE-----\nb\n-----END PGP MESSAGE-----',
        payloadBodySha256: 'e'.repeat(64),
      },
    });

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
    app.set('trust proxy', 1);
    app.setGlobalPrefix('api');
    await app.init();

    const login = await api().post('/api/auth/login').set('X-Forwarded-For', '198.51.100.230').send({ email: 'owner@core-loop.test', password: PASSWORD });
    expect(login.status).toBe(200);
    token = login.body.token;
  });

  afterAll(async () => {
    github?.close();
    delete process.env.GITHUB_API_URL;
    await app?.close();
    await superDb?.$disconnect();
  });

  it('runs the whole defender loop with audited, version-checked transitions', async () => {
    // The workspace reads the version with no organization header; the guard scopes it by report id.
    const read = await api().get(`/api/v1/reports/${REPORT}`).set('Authorization', `Bearer ${token}`);
    expect(read.status).toBe(200);
    expect(read.body).toMatchObject({ id: REPORT, programId: PROGRAM, state: 'NEW', stateVersion: 1 });
    expect((await api().get(`/api/v1/reports/${REPORT}`)).status).toBe(401);

    expect((await transition('TRIAGING')).status).toBe(200);
    // A stale version is refused.
    const stale = await authed(api().patch(`/api/v1/reports/${REPORT}/state`)).send({ targetState: 'ACCEPTED', expectedStateVersion: 1 });
    expect(stale.status).toBe(409);

    expect((await transition('ACCEPTED')).status).toBe(200);
    const accepted = await superDb.report.findUniqueOrThrow({ where: { id: REPORT } });
    expect(accepted.slaRemediationDue).not.toBeNull(); // CVSS 9.1 -> Critical 14-day fix target

    // FR-6.1a: no FIX_PROPOSED without a numbered proposal, and no deployment before the proposal.
    expect((await transition('FIX_PROPOSED')).status).toBe(400);
    expect((await remediation({ status: 'DEPLOYED', deploymentEnv: 'Staging', deployedVersion: '1' })).status).toBe(409);
    expect((await remediation({ status: 'VERIFIED' })).status).toBe(400);

    // A proposal that is cancelled is superseded; the next proposal is attempt 2.
    const cancelled = await propose(1);
    // G-09 / FR-6.1b: cancelling a fix needs an encrypted reason.
    expect((await transition('ACCEPTED')).status).toBe(400);
    expect((await transition('ACCEPTED', { auditJustificationCiphertext: notes })).status).toBe(200);
    expect((await superDb.remediationRecord.findUniqueOrThrow({ where: { id: cancelled } })).status).toBe('SUPERSEDED');

    // Attempt 2: propose, deploy (environment and version required), request retest for exactly that attempt.
    await propose(2);
    expect((await remediation({ status: 'DEPLOYED', deploymentEnv: 'moon', deployedVersion: '1' })).status).toBe(400);
    expect((await transition('RETEST_PENDING')).status).toBe(400); // not deployed, and no attempt named
    const rem1 = await deploy(2);
    expect((await transition('RETEST_PENDING', { remediationRecordId: cancelled })).status).toBe(400);
    expect((await transition('RETEST_PENDING', { remediationRecordId: rem1 })).status).toBe(200);

    // Retest fails: plaintext notes and a wrong attempt are refused, then the real failure loops back.
    expect((await transition('ACCEPTED', { remediationRecordId: rem1, verificationNotesCiphertext: 'still broken' })).status).toBe(400);
    expect((await transition('ACCEPTED', { remediationRecordId: REPORT, verificationNotesCiphertext: notes })).status).toBe(409);
    expect((await transition('ACCEPTED', { remediationRecordId: rem1, verificationNotesCiphertext: notes })).status).toBe(200);
    expect((await superDb.remediationRecord.findUniqueOrThrow({ where: { id: rem1 } })).status).toBe('FAILED');

    // Attempt 2: the failed attempt can no longer be used to close the report.
    await propose(3);
    const rem2 = await deploy(3);
    expect((await transition('RETEST_PENDING', { remediationRecordId: rem2 })).status).toBe(200);
    expect(
      (await transition('VERIFIED_INTERNAL', { remediationRecordId: rem1, verificationNotesCiphertext: notes, verifierAuthoredFix: false })).status,
    ).toBe(409);
    const verified = await transition('VERIFIED_INTERNAL', { remediationRecordId: rem2, verificationNotesCiphertext: notes, verifierAuthoredFix: true });
    expect(verified.status).toBe(200);
    expect(verified.body).toMatchObject({ toState: 'VERIFIED_INTERNAL' });

    const final = await superDb.report.findUniqueOrThrow({ where: { id: REPORT } });
    expect(final.state).toBe('VERIFIED_INTERNAL');
    expect((await superDb.remediationRecord.findUniqueOrThrow({ where: { id: rem2 } })).status).toBe('VERIFIED');
    const evidence = await superDb.retestEvidence.findMany({ where: { reportId: REPORT }, orderBy: { retestDate: 'asc' } });
    expect(evidence.map((e) => [e.attemptNo, e.fixConfirmed, e.verifierAuthoredFix, e.verifierActorType])).toEqual([
      [2, false, false, 'DEFENDER'],
      [3, true, true, 'DEFENDER'],
    ]);
    expect(evidence.every((e) => e.verificationNotesCiphertext?.startsWith('-----BEGIN PGP MESSAGE-----'))).toBe(true);

    const events = await superDb.auditEvent.findMany({ where: { organizationId: ORG, reportId: REPORT }, orderBy: { tenantSeqNo: 'asc' } });
    expect(events.map((e) => e.action)).toEqual(
      expect.arrayContaining(['REMEDIATION_PROPOSED', 'REMEDIATION_DEPLOYED', 'RETEST_FAILED', 'VERIFIED_INTERNAL']),
    );
    expect(events.filter((e) => e.action === 'REMEDIATION_PROPOSED')).toHaveLength(3);
    expect(events.filter((e) => e.action === 'REMEDIATION_DEPLOYED')).toHaveLength(2);

    // The report's own activity feed (workspace Activity tab) lists exactly this report's events.
    const feed = await authed(api().get(`/api/v1/audit/events?reportId=${REPORT}&limit=100`));
    expect(feed.status).toBe(200);
    expect(feed.body.length).toBe(events.length);
    expect(feed.body.every((e: { reportId: string }) => e.reportId === REPORT)).toBe(true);
    expect((await authed(api().get('/api/v1/audit/events?reportId=not-a-uuid'))).status).toBe(400);

    const audit = app.get(AuditService);
    const chain = await audit.verifyOrganizationChain(ORG, 'core-loop');
    expect(chain.valid).toBe(true);
  });
});
