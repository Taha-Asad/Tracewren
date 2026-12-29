import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import * as openpgp from 'openpgp';
import {
  assertExpiresWindow,
  assertManifestSlug,
  buildSecurityTxtManifest,
  classifyExpiry,
  computeExpiresAt,
  parseManifestExpires,
  resolvePublicBaseUrl,
} from './security-txt.manifest.js';
import { sha256HexUtf8, verifyCleartextManifest } from './security-txt.verify.js';
import { SecurityTxtService } from './security-txt.service.js';
import { SecurityTxtController } from './security-txt.controller.js';
import { StepUpMfaGuard } from '../auth/guards/step-up-mfa.guard.js';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator.js';

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const PROGRAM = '33333333-3333-4333-8333-333333333333';
const OWNER = '44444444-4444-4444-8444-444444444444';
const BASE = 'https://bbt.example';
const DAY = 24 * 60 * 60 * 1000;
// Real clock (whole seconds): openpgp refuses signatures dated before the key's creation time.
const NOW = new Date(Math.floor(Date.now() / 1000) * 1000);

interface TestKey {
  privateKey: openpgp.PrivateKey;
  publicKeyArmor: string;
  fingerprint: string;
}

async function makeKey(name: string): Promise<TestKey> {
  const { privateKey, publicKey } = await openpgp.generateKey({
    type: 'curve25519',
    userIDs: [{ name }],
    format: 'object',
    date: new Date(NOW.getTime() - 2 * DAY),
    config: { v6Keys: true },
  });
  return { privateKey, publicKeyArmor: publicKey.armor(), fingerprint: publicKey.getFingerprint() };
}

async function signText(key: TestKey, text: string, date?: Date): Promise<string> {
  return String(
    await openpgp.sign({
      message: await openpgp.createCleartextMessage({ text }),
      signingKeys: key.privateKey,
      date,
      config: { v6Keys: true },
    }),
  );
}

let owner: TestKey;
let stranger: TestKey;

beforeAll(async () => {
  owner = await makeKey('Owner');
  stranger = await makeKey('Stranger');
});

const savedEnv = { APP_URL: process.env.APP_URL, NODE_ENV: process.env.NODE_ENV };
beforeEach(() => {
  process.env.APP_URL = BASE;
});
afterEach(() => {
  process.env.APP_URL = savedEnv.APP_URL;
  process.env.NODE_ENV = savedEnv.NODE_ENV;
});

describe('security.txt manifest builder (FR-2.1)', () => {
  it('builds the canonical RFC 9116 directives from the origin and slug only', () => {
    const text = buildSecurityTxtManifest({ baseUrl: BASE, slug: 'acme', expiresAt: new Date('2027-06-01T00:00:00.000Z') });
    expect(text).toBe(
      [
        'Contact: https://bbt.example/programs/acme',
        'Expires: 2027-06-01T00:00:00.000Z',
        'Encryption: https://bbt.example/api/v1/programs/acme/pgp-key.asc',
        'Policy: https://bbt.example/programs/acme',
        'Acknowledgments: https://bbt.example/programs/acme#acknowledgments',
        'Preferred-Languages: en',
        'Canonical: https://bbt.example/api/v1/programs/acme/security.txt',
        '',
      ].join('\n'),
    );
  });

  it.each(['../etc/passwd', 'acme\nContact: https://evil.test', '', 'a'.repeat(81), 'Acme Corp'])(
    'rejects unsafe slug %j',
    (slug) => {
      expect(() => assertManifestSlug(slug)).toThrow(BadRequestException);
    },
  );

  it('caps Expires at 1..365 whole days and truncates to seconds', () => {
    expect(() => computeExpiresAt(0, NOW)).toThrow(BadRequestException);
    expect(() => computeExpiresAt(366, NOW)).toThrow(BadRequestException);
    expect(() => computeExpiresAt(1.5, NOW)).toThrow(BadRequestException);
    const at = computeExpiresAt(365, new Date('2026-12-20T12:00:00.789Z'));
    expect(at.toISOString()).toBe('2027-12-20T12:00:00.000Z');
  });

  it('parses exactly one well-formed Expires line', () => {
    expect(parseManifestExpires('Expires: 2027-01-01T00:00:00.000Z\n').toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(() => parseManifestExpires('Contact: x\n')).toThrow(BadRequestException);
    expect(() =>
      parseManifestExpires('Expires: 2027-01-01T00:00:00.000Z\nExpires: 2099-01-01T00:00:00.000Z\n'),
    ).toThrow(BadRequestException);
    expect(() => parseManifestExpires('Expires: tomorrow\n')).toThrow(BadRequestException);
  });

  it('rejects an Expires in the past or beyond 365 days', () => {
    expect(() => assertExpiresWindow(new Date(NOW.getTime() - 1000), NOW)).toThrow(BadRequestException);
    expect(() => assertExpiresWindow(new Date(NOW.getTime() + 367 * DAY), NOW)).toThrow(BadRequestException);
    expect(() => assertExpiresWindow(new Date(NOW.getTime() + 365 * DAY), NOW)).not.toThrow();
  });

  it('warns inside the last 30 days and reports expiry', () => {
    expect(classifyExpiry(new Date(NOW.getTime() + 31 * DAY), NOW).status).toBe('VALID');
    expect(classifyExpiry(new Date(NOW.getTime() + 29 * DAY), NOW)).toEqual({ status: 'EXPIRING_SOON', daysRemaining: 29 });
    expect(classifyExpiry(new Date(NOW.getTime() - DAY), NOW).status).toBe('EXPIRED');
  });
});

describe('resolvePublicBaseUrl', () => {
  it('fails closed in production without APP_URL or with http', () => {
    expect(() => resolvePublicBaseUrl({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toThrow(ServiceUnavailableException);
    expect(() =>
      resolvePublicBaseUrl({ NODE_ENV: 'production', APP_URL: 'http://bbt.example' } as NodeJS.ProcessEnv),
    ).toThrow(ServiceUnavailableException);
  });

  it('rejects credentials, queries and non-http schemes', () => {
    expect(() => resolvePublicBaseUrl({ APP_URL: 'https://u:p@bbt.example' } as NodeJS.ProcessEnv)).toThrow();
    expect(() => resolvePublicBaseUrl({ APP_URL: 'https://bbt.example/?x=1' } as NodeJS.ProcessEnv)).toThrow();
    expect(() => resolvePublicBaseUrl({ APP_URL: 'javascript:alert(1)' } as NodeJS.ProcessEnv)).toThrow();
  });

  it('uses localhost in development and the bare origin otherwise', () => {
    expect(resolvePublicBaseUrl({} as NodeJS.ProcessEnv)).toBe('http://localhost:3000');
    expect(resolvePublicBaseUrl({ NODE_ENV: 'production', APP_URL: 'https://bbt.example/app/' } as NodeJS.ProcessEnv)).toBe(
      'https://bbt.example',
    );
  });
});

describe('verifyCleartextManifest (FR-2.2/2.3)', () => {
  it('accepts a cleartext signature by a registered key and returns its v6 fingerprint', async () => {
    const signed = await signText(owner, 'Contact: https://bbt.example/programs/acme\n');
    const result = await verifyCleartextManifest({
      signedManifest: signed,
      candidates: [{ fingerprint: owner.fingerprint, publicKeyArmor: owner.publicKeyArmor }],
    });
    expect(result.signerFingerprint).toBe(owner.fingerprint);
    expect(result.signerFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(result.text).toBe('Contact: https://bbt.example/programs/acme\n');
    expect(result.sha256).toBe(sha256HexUtf8(signed));
  });

  it('rejects a manifest whose text was changed after signing', async () => {
    const signed = await signText(owner, 'Expires: 2027-01-01T00:00:00.000Z\n');
    await expect(
      verifyCleartextManifest({
        signedManifest: signed.replace('2027-01-01', '2099-01-01'),
        candidates: [{ fingerprint: owner.fingerprint, publicKeyArmor: owner.publicKeyArmor }],
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects a signature made by a key that is not registered to the caller', async () => {
    const signed = await signText(stranger, 'Contact: x\n');
    await expect(
      verifyCleartextManifest({
        signedManifest: signed,
        candidates: [{ fingerprint: owner.fingerprint, publicKeyArmor: owner.publicKeyArmor }],
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('never trusts a stored key whose armor does not hash to its recorded fingerprint', async () => {
    const signed = await signText(stranger, 'Contact: x\n');
    await expect(
      verifyCleartextManifest({
        signedManifest: signed,
        candidates: [{ fingerprint: owner.fingerprint, publicKeyArmor: stranger.publicKeyArmor }],
      }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects non-cleartext input, empty candidates and oversized bodies', async () => {
    const cand = [{ fingerprint: owner.fingerprint, publicKeyArmor: owner.publicKeyArmor }];
    await expect(verifyCleartextManifest({ signedManifest: 'Contact: x', candidates: cand })).rejects.toThrow(
      BadRequestException,
    );
    const signed = await signText(owner, 'Contact: x\n');
    await expect(verifyCleartextManifest({ signedManifest: signed, candidates: [] })).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(
      verifyCleartextManifest({ signedManifest: signed + ' '.repeat(17 * 1024), candidates: cand }),
    ).rejects.toThrow(BadRequestException);
  });
});

function makeService(opts: {
  program?: Partial<Record<string, unknown>> | null;
  ownerKeys?: TestKey[];
  keyActive?: boolean;
  publicRow?: Record<string, unknown> | null;
}) {
  const program =
    opts.program === null
      ? null
      : {
          id: PROGRAM,
          slug: 'acme',
          visibility: 'PUBLIC',
          organizationId: ORG,
          securityTxtCleartext: null,
          securityTxtSha256: null,
          securityTxtSignerFingerprint: null,
          securityTxtSignedAt: null,
          securityTxtExpiresAt: null,
          ...(opts.program ?? {}),
        };
  const tx = {
    program: {
      findFirst: vi.fn(async ({ where }: any) =>
        program && where.id === program.id && where.organizationId === program.organizationId ? program : null,
      ),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
  };
  const tenantCalls: string[] = [];
  const prisma = {
    withTenantContext: vi.fn(async (orgId: string, fn: (t: any) => any) => {
      tenantCalls.push(orgId);
      return fn(tx);
    }),
    userKey: {
      findMany: vi.fn(async () =>
        (opts.ownerKeys ?? [owner]).map((k) => ({ fingerprint: k.fingerprint, publicKeyArmor: k.publicKeyArmor })),
      ),
      findUnique: vi.fn(async () => ({ isActive: opts.keyActive ?? true })),
    },
    $queryRaw: vi.fn(async () => (opts.publicRow ? [opts.publicRow] : [])),
  };
  const audit = { appendEvent: vi.fn(async () => ({})) };
  const service = new SecurityTxtService(prisma as any, audit as any);
  return { service, prisma, tx, audit, tenantCalls };
}

async function ownerSignedDraft(service: SecurityTxtService, days = 365, key: TestKey = owner) {
  const draft = await service.buildDraft({ organizationId: ORG, role: 'ORG_OWNER', programId: PROGRAM, expiresInDays: days, now: NOW });
  return { draft, signed: await signText(key, draft.manifest, NOW) };
}

describe('SecurityTxtService draft and publish', () => {
  it('builds a draft for the owner inside the tenant context', async () => {
    const { service, tenantCalls } = makeService({});
    const draft = await service.buildDraft({ organizationId: ORG, role: 'ORG_OWNER', programId: PROGRAM, expiresInDays: 90, now: NOW });
    expect(tenantCalls).toEqual([ORG]);
    expect(draft.manifest).toContain('Canonical: https://bbt.example/api/v1/programs/acme/security.txt');
    expect(draft.expiresAt).toBe(new Date(NOW.getTime() + 90 * DAY).toISOString());
  });

  it.each(['ORG_ADMIN', 'ORG_DEFENDER', 'ORG_READONLY', undefined])('refuses role %s', async (role) => {
    const { service, prisma } = makeService({});
    await expect(
      service.buildDraft({ organizationId: ORG, role, programId: PROGRAM, expiresInDays: 30, now: NOW }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.publish({ organizationId: ORG, organizationSlug: 'o', userId: OWNER, role, programId: PROGRAM, signedManifest: 'x', now: NOW }),
    ).rejects.toThrow(ForbiddenException);
    expect(prisma.userKey.findMany).not.toHaveBeenCalled();
  });

  it('does not reach a program that belongs to another organization', async () => {
    const { service } = makeService({ program: { organizationId: OTHER_ORG } });
    await expect(
      service.buildDraft({ organizationId: ORG, role: 'ORG_OWNER', programId: PROGRAM, expiresInDays: 30, now: NOW }),
    ).rejects.toThrow(NotFoundException);
  });

  it('refuses invite-only programs', async () => {
    const { service } = makeService({ program: { visibility: 'INVITE_ONLY' } });
    await expect(
      service.buildDraft({ organizationId: ORG, role: 'ORG_OWNER', programId: PROGRAM, expiresInDays: 30, now: NOW }),
    ).rejects.toThrow(BadRequestException);
  });

  it('stores an owner-signed manifest and writes the audit event in the same transaction', async () => {
    const { service, tx, audit } = makeService({});
    const { signed } = await ownerSignedDraft(service);
    const result = await service.publish({
      organizationId: ORG, organizationSlug: 'acme-org', userId: OWNER, role: 'ORG_OWNER', programId: PROGRAM, signedManifest: signed, now: NOW,
    });
    const stored = (tx.program.updateMany.mock.calls[0] as any)[0];
    expect(stored.where).toEqual({ id: PROGRAM, organizationId: ORG });
    expect(stored.data.securityTxtSignerFingerprint).toBe(owner.fingerprint);
    expect(stored.data.securityTxtSha256).toBe(sha256HexUtf8(stored.data.securityTxtCleartext));
    expect(stored.data.securityTxtCleartext.startsWith('-----BEGIN PGP SIGNED MESSAGE-----')).toBe(true);
    expect(result).toMatchObject({ published: true, status: 'VALID', signerFingerprint: owner.fingerprint });
    expect(audit.appendEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'SECURITY_TXT_PUBLISHED',
        targetEntityId: PROGRAM,
        actorUserId: OWNER,
        evidencePayloadSha256: stored.data.securityTxtSha256,
      }),
      tx,
    );
  });

  it('rejects text the owner altered and re-signed (canonical content is enforced)', async () => {
    const { service, tx } = makeService({});
    const { draft } = await ownerSignedDraft(service);
    const evil = draft.manifest.replace('Contact: https://bbt.example/programs/acme', 'Contact: https://evil.test');
    await expect(
      service.publish({
        organizationId: ORG, organizationSlug: 'o', userId: OWNER, role: 'ORG_OWNER', programId: PROGRAM,
        signedManifest: await signText(owner, evil, NOW), now: NOW,
      }),
    ).rejects.toThrow(BadRequestException);
    expect(tx.program.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a manifest signed for another program slug', async () => {
    const { service } = makeService({});
    const other = buildSecurityTxtManifest({ baseUrl: BASE, slug: 'other', expiresAt: new Date(NOW.getTime() + 30 * DAY) });
    await expect(
      service.publish({
        organizationId: ORG, organizationSlug: 'o', userId: OWNER, role: 'ORG_OWNER', programId: PROGRAM,
        signedManifest: await signText(owner, other, NOW), now: NOW,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects an Expires beyond 365 days even when correctly signed', async () => {
    const { service } = makeService({});
    const text = buildSecurityTxtManifest({ baseUrl: BASE, slug: 'acme', expiresAt: new Date(NOW.getTime() + 400 * DAY) });
    await expect(
      service.publish({
        organizationId: ORG, organizationSlug: 'o', userId: OWNER, role: 'ORG_OWNER', programId: PROGRAM,
        signedManifest: await signText(owner, text, NOW), now: NOW,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects a signature dated in the future', async () => {
    const { service } = makeService({});
    const { draft } = await ownerSignedDraft(service);
    await expect(
      service.publish({
        organizationId: ORG, organizationSlug: 'o', userId: OWNER, role: 'ORG_OWNER', programId: PROGRAM,
        signedManifest: await signText(owner, draft.manifest, new Date(NOW.getTime() + DAY)), now: NOW,
      }),
    ).rejects.toThrow(UnauthorizedException); // openpgp itself refuses signatures dated after the verifier clock

    // Second layer: the service's own skew check, against the server's notion of now.
    const earlier = new Date(NOW.getTime() - DAY);
    const draftEarlier = await service.buildDraft({ organizationId: ORG, role: 'ORG_OWNER', programId: PROGRAM, expiresInDays: 30, now: earlier });
    await expect(
      service.publish({
        organizationId: ORG, organizationSlug: 'o', userId: OWNER, role: 'ORG_OWNER', programId: PROGRAM,
        signedManifest: await signText(owner, draftEarlier.manifest, NOW), now: earlier,
      }),
    ).rejects.toThrow(/dated in the future/);
  });

  it('rejects a manifest signed by someone else, or when the owner has no active key', async () => {
    const { service } = makeService({});
    const { signed } = await ownerSignedDraft(service, 365, stranger);
    await expect(
      service.publish({ organizationId: ORG, organizationSlug: 'o', userId: OWNER, role: 'ORG_OWNER', programId: PROGRAM, signedManifest: signed, now: NOW }),
    ).rejects.toThrow(UnauthorizedException);

    const noKeys = makeService({ ownerKeys: [] });
    const own = await ownerSignedDraft(noKeys.service);
    await expect(
      noKeys.service.publish({ organizationId: ORG, organizationSlug: 'o', userId: OWNER, role: 'ORG_OWNER', programId: PROGRAM, signedManifest: own.signed, now: NOW }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('only loads the caller’s own active primary signing keys', async () => {
    const { service, prisma } = makeService({});
    const { signed } = await ownerSignedDraft(service);
    await service.publish({ organizationId: ORG, organizationSlug: 'o', userId: OWNER, role: 'ORG_OWNER', programId: PROGRAM, signedManifest: signed, now: NOW });
    expect(prisma.userKey.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: OWNER, isActive: true, keyType: 'PRIMARY_SIGNING' } }),
    );
  });
});

async function publicRowFor(opts: { expiresAt: Date; tamper?: boolean }) {
  const text = buildSecurityTxtManifest({ baseUrl: BASE, slug: 'acme', expiresAt: opts.expiresAt });
  let signed = await signText(owner, text, NOW);
  if (opts.tamper) signed = signed.replace('Contact: https://bbt.example', 'Contact: https://evil.test');
  return {
    program_slug: 'acme',
    organization_name: 'Acme',
    organization_domain: 'acme.example',
    domain_verified: true,
    security_txt_cleartext: signed,
    security_txt_sha256: sha256HexUtf8(signed),
    signer_fingerprint: owner.fingerprint,
    signer_public_key: owner.publicKeyArmor,
    signed_at: NOW,
    expires_at: opts.expiresAt,
  };
}

describe('SecurityTxtService public serving and verification', () => {
  it('serves a valid manifest and re-verifies it on every request', async () => {
    const row = await publicRowFor({ expiresAt: new Date(NOW.getTime() + 200 * DAY) });
    const { service } = makeService({ publicRow: row });
    const record = await service.getPublicRecord('acme', NOW);
    expect(record.status).toBe('VALID');
    expect(record.signerFingerprint).toBe(owner.fingerprint);
    expect(record.crossCheckUrl).toBe('https://acme.example/.well-known/security.txt');
    expect(await service.getPublicManifestText('acme', NOW)).toBe(row.security_txt_cleartext);
  });

  it('flags and withholds a manifest whose stored text no longer verifies', async () => {
    const { service } = makeService({ publicRow: await publicRowFor({ expiresAt: new Date(NOW.getTime() + 200 * DAY), tamper: true }) });
    expect((await service.getPublicRecord('acme', NOW)).status).toBe('SIGNATURE_INVALID');
    await expect(service.getPublicManifestText('acme', NOW)).rejects.toThrow(NotFoundException);
  });

  it('withholds a manifest signed with a since-revoked key', async () => {
    const { service } = makeService({ keyActive: false, publicRow: await publicRowFor({ expiresAt: new Date(NOW.getTime() + 200 * DAY) }) });
    expect((await service.getPublicRecord('acme', NOW)).status).toBe('KEY_REVOKED');
    await expect(service.getPublicManifestText('acme', NOW)).rejects.toThrow(NotFoundException);
  });

  it('withholds an expired manifest but still serves one inside the warning window', async () => {
    const row = await publicRowFor({ expiresAt: new Date(NOW.getTime() + 10 * DAY) });
    const { service } = makeService({ publicRow: row });
    expect((await service.getPublicRecord('acme', NOW)).status).toBe('EXPIRING_SOON');
    await expect(service.getPublicManifestText('acme', new Date(NOW.getTime() + 11 * DAY))).rejects.toThrow(NotFoundException);
  });

  it('does not offer a cross-check URL for an unverified domain', async () => {
    const row = { ...(await publicRowFor({ expiresAt: new Date(NOW.getTime() + 200 * DAY) })), domain_verified: false };
    const { service } = makeService({ publicRow: row });
    expect((await service.getPublicRecord('acme', NOW)).crossCheckUrl).toBeNull();
  });

  it('returns 404 for unknown programs and for unsafe slugs without querying', async () => {
    const { service, prisma } = makeService({ publicRow: null });
    await expect(service.getPublicManifestText('acme', NOW)).rejects.toThrow(NotFoundException);
    prisma.$queryRaw.mockClear();
    await expect(service.getPublicManifestText('../../etc/passwd', NOW)).rejects.toThrow(NotFoundException);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('reports dashboard status, including not-published and expiring-soon', async () => {
    const none = makeService({});
    expect(await none.service.getStatus({ organizationId: ORG, programId: PROGRAM, now: NOW })).toMatchObject({ published: false, status: 'NOT_PUBLISHED' });
    const soon = makeService({
      program: {
        securityTxtCleartext: 'signed', securityTxtSha256: 'a'.repeat(64), securityTxtSignerFingerprint: owner.fingerprint,
        securityTxtSignedAt: NOW, securityTxtExpiresAt: new Date(NOW.getTime() + 12 * DAY),
      },
    });
    expect(await soon.service.getStatus({ organizationId: ORG, programId: PROGRAM, now: NOW })).toMatchObject({ status: 'EXPIRING_SOON', daysRemaining: 12 });
  });
});

describe('SecurityTxtController guards', () => {
  const proto = SecurityTxtController.prototype as any;
  const guardsOf = (name: string): unknown[] => Reflect.getMetadata('__guards__', proto[name]) ?? [];

  it('requires a fresh TOTP step-up to publish', () => {
    expect(guardsOf('publish')).toContain(StepUpMfaGuard);
    expect(guardsOf('createDraft')).not.toContain(StepUpMfaGuard);
  });

  it('exposes only the served file and the verification bundle publicly', () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, proto.getProgramSecurityTxt)).toBe(true);
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, proto.getPublicVerification)).toBe(true);
    for (const name of ['getStatus', 'createDraft', 'publish']) {
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, proto[name])).toBeUndefined();
    }
  });
});
