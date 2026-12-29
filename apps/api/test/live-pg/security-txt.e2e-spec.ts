/**
 * Live signed security.txt (FR-2.1/2.2/2.3) under FORCE RLS (run by test/live-pg/run-live-pg.sh, never on its own).
 * SecurityTxtService and AuditService connect as `bbt_live_app` (member of bbt_app_runtime, NOSUPERUSER,
 * NOBYPASSRLS); fixtures are written through a separate superuser client.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import * as openpgp from 'openpgp';
import { SecurityTxtModule } from '../../src/security-txt/security-txt.module.js';
import { SecurityTxtService } from '../../src/security-txt/security-txt.service.js';

const APP_URL = process.env.LIVE_PG_APP_URL || '';
const SUPER_URL = process.env.LIVE_PG_SUPER_URL || '';

function assertLocal(url: string, name: string): void {
  if (!url) throw new Error(`${name} must be set (run via test/live-pg/run-live-pg.sh).`);
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing non-local database host');
}

const ORG = '00000000-0000-4000-8000-0000000000f1';
const OTHER_ORG = '00000000-0000-4000-8000-0000000000f5';
const PROGRAM = '00000000-0000-4000-8000-0000000000f2';
const PRIVATE_PROGRAM = '00000000-0000-4000-8000-0000000000f6';
const OWNER = '00000000-0000-4000-8000-0000000000f3';
const DAY = 24 * 60 * 60 * 1000;

describe('Live signed security.txt as the runtime role (FORCE RLS)', () => {
  let superDb: PrismaClient;
  let svc: SecurityTxtService;
  let close: (() => Promise<void>) | undefined;
  let privateKey: openpgp.PrivateKey;
  let fingerprint: string;

  beforeAll(async () => {
    assertLocal(APP_URL, 'LIVE_PG_APP_URL');
    assertLocal(SUPER_URL, 'LIVE_PG_SUPER_URL');
    process.env.DATABASE_URL = APP_URL;
    process.env.DIRECT_DATABASE_URL = APP_URL;
    process.env.APP_URL = 'https://bbt.example';

    const kp = await openpgp.generateKey({
      type: 'curve25519',
      userIDs: [{ name: 'Live Owner' }],
      format: 'object',
      date: new Date(Date.now() - DAY),
      config: { v6Keys: true },
    });
    privateKey = kp.privateKey;
    fingerprint = kp.publicKey.getFingerprint();

    superDb = new PrismaClient({ datasources: { db: { url: SUPER_URL } } });
    await superDb.organization.createMany({
      data: [
        { id: ORG, name: 'Signed Org', slug: 'signed-org', domain: 'signed.example', domainVerified: true, onboardingCompletedAt: new Date() },
        { id: OTHER_ORG, name: 'Other Org', slug: 'other-org', onboardingCompletedAt: new Date() },
      ],
    });
    await superDb.user.create({ data: { id: OWNER, email: 'owner@signed.test' } });
    await superDb.userMembership.create({ data: { userId: OWNER, organizationId: ORG, role: 'ORG_OWNER', status: 'ACTIVE' } });
    await superDb.userKey.create({
      data: { userId: OWNER, publicKeyArmor: kp.publicKey.armor(), fingerprint, keyType: 'PRIMARY_SIGNING', isActive: true },
    });
    await superDb.program.createMany({
      data: [
        { id: PROGRAM, organizationId: ORG, name: 'Signed', slug: 'signed-prog', recoveryPublicKey: 'k', policyMarkdown: 'p' },
        { id: PRIVATE_PROGRAM, organizationId: ORG, name: 'Private', slug: 'private-prog', visibility: 'INVITE_ONLY', recoveryPublicKey: 'k', policyMarkdown: 'p' },
      ],
    });

    const moduleRef = await Test.createTestingModule({ imports: [SecurityTxtModule] }).compile();
    await moduleRef.init();
    svc = moduleRef.get(SecurityTxtService);
    close = () => moduleRef.close();
  });

  afterAll(async () => {
    await close?.();
    await superDb?.$disconnect();
  });

  async function sign(text: string): Promise<string> {
    return String(
      await openpgp.sign({ message: await openpgp.createCleartextMessage({ text }), signingKeys: privateKey, config: { v6Keys: true } }),
    );
  }

  it('has nothing to serve before the owner signs', async () => {
    await expect(svc.getPublicManifestText('signed-prog')).rejects.toThrow(NotFoundException);
  });

  it('cannot reach the program from another tenant context', async () => {
    await expect(
      svc.buildDraft({ organizationId: OTHER_ORG, role: 'ORG_OWNER', programId: PROGRAM, expiresInDays: 30 }),
    ).rejects.toThrow(NotFoundException);
  });

  it('publishes an owner-signed manifest, audits it, and serves it through the definer lookup', async () => {
    const draft = await svc.buildDraft({ organizationId: ORG, role: 'ORG_OWNER', programId: PROGRAM, expiresInDays: 365 });
    const signed = await sign(draft.manifest);
    const result = await svc.publish({
      organizationId: ORG, organizationSlug: 'signed-org', userId: OWNER, role: 'ORG_OWNER', programId: PROGRAM, signedManifest: signed,
    });
    expect(result).toMatchObject({ published: true, status: 'VALID', signerFingerprint: fingerprint });

    const served = await svc.getPublicManifestText('signed-prog');
    expect(served.startsWith('-----BEGIN PGP SIGNED MESSAGE-----')).toBe(true);
    expect(served).toContain('Canonical: https://bbt.example/api/v1/programs/signed-prog/security.txt');

    const record = await svc.getPublicRecord('signed-prog');
    expect(record).toMatchObject({
      status: 'VALID', signerFingerprint: fingerprint, crossCheckUrl: 'https://signed.example/.well-known/security.txt',
    });

    const events = await superDb.auditEvent.findMany({ where: { organizationId: ORG, action: 'SECURITY_TXT_PUBLISHED' } });
    expect(events).toHaveLength(1);
    expect(events[0].actorUserId).toBe(OWNER);

    const status = await svc.getStatus({ organizationId: ORG, programId: PROGRAM });
    expect(status).toMatchObject({ published: true, status: 'VALID' });
  });

  it.each(['security_txt_sha256', 'security_txt_signer_fingerprint', 'security_txt_expires_at'])(
    'enforces the all-or-nothing database constraint (clearing %s alone is rejected)',
    async (column) => {
      await expect(
        superDb.$executeRawUnsafe(`UPDATE bbt_core.programs SET ${column} = NULL WHERE id = '${PROGRAM}'`),
      ).rejects.toThrow(/programs_security_txt_complete_chk/);
    },
  );

  it('withholds the file once the signing key is revoked, and for invite-only programs', async () => {
    await superDb.userKey.update({ where: { fingerprint }, data: { isActive: false, revokedAt: new Date() } });
    expect((await svc.getPublicRecord('signed-prog')).status).toBe('KEY_REVOKED');
    await expect(svc.getPublicManifestText('signed-prog')).rejects.toThrow(NotFoundException);
    await expect(svc.getPublicManifestText('private-prog')).rejects.toThrow(NotFoundException);
  });
});
