/**
 * Live DNS domain verification (FR-2.5 / BYP-004) under FORCE RLS. Run by test/live-pg/run-live-pg.sh.
 * AuthService connects as `bbt_live_app` (bbt_app_runtime). The first test uses real public DNS: the
 * project owner published `_bbt-challenge.wreckwright.com` for the disposable organization
 * 00000000-0000-4000-8000-0000000000c1 (created by the runtime-role suite, upserted here).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaService } from '../../src/database/prisma.service.js';
import { AuthService } from '../../src/auth/auth.service.js';

const APP_URL = process.env.LIVE_PG_APP_URL || '';
const SUPER_URL = process.env.LIVE_PG_SUPER_URL || '';

function assertLocal(url: string, name: string): void {
  if (!url) throw new Error(`${name} must be set (run via test/live-pg/run-live-pg.sh).`);
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing non-local database host');
}

const PUBLISHED_ORG = '00000000-0000-4000-8000-0000000000c1';
const OTHER_ORG = '00000000-0000-4000-8000-d0d0d0000002';
const OWNER = '00000000-0000-4000-8000-d0d0d0000003';
const DEFENDER = '00000000-0000-4000-8000-d0d0d0000004';

class StubDnsAuthService extends AuthService {
  records: string[][] = [];
  protected override resolveDnsTxt(): Promise<string[][]> {
    return Promise.resolve(this.records);
  }
}

describe('Live domain verification as the runtime role (FORCE RLS)', () => {
  let superDb: PrismaClient;
  let prisma: PrismaService;

  beforeAll(async () => {
    assertLocal(APP_URL, 'LIVE_PG_APP_URL');
    assertLocal(SUPER_URL, 'LIVE_PG_SUPER_URL');
    process.env.DATABASE_URL = APP_URL;
    process.env.DIRECT_DATABASE_URL = APP_URL;
    superDb = new PrismaClient({ datasources: { db: { url: SUPER_URL } } });
    prisma = new PrismaService();
    await prisma.$connect();

    await superDb.organization.upsert({
      where: { id: PUBLISHED_ORG },
      create: { id: PUBLISHED_ORG, name: 'Runtime A', slug: 'runtime-a-dns', onboardingCompletedAt: new Date() },
      update: {},
    });
    await superDb.organization.create({ data: { id: OTHER_ORG, name: 'Other DNS', slug: 'other-dns', onboardingCompletedAt: new Date() } });
    await superDb.user.createMany({ data: [{ id: OWNER, email: 'owner@dns.test' }, { id: DEFENDER, email: 'defender@dns.test' }] });
    await superDb.userMembership.createMany({
      data: [
        { userId: OWNER, organizationId: PUBLISHED_ORG, role: 'ORG_OWNER', status: 'ACTIVE' },
        { userId: OWNER, organizationId: OTHER_ORG, role: 'ORG_OWNER', status: 'ACTIVE' },
        { userId: DEFENDER, organizationId: PUBLISHED_ORG, role: 'ORG_DEFENDER', status: 'ACTIVE' },
      ],
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    await superDb?.$disconnect();
  });

  it('verifies the published wreckwright.com challenge over real DNS and persists it under RLS', async () => {
    const auth = new AuthService(prisma);
    expect(auth.computeDomainChallengeToken(PUBLISHED_ORG, 'wreckwright.com')).toBe('bbt-verify=50fd05269fbd4a7747dc6f03e4738b4d');

    const res = await auth.verifyDomain(OWNER, { organizationId: PUBLISHED_ORG, domain: 'WreckWright.com ' });
    expect(res).toMatchObject({ verified: true, domain: 'wreckwright.com', challengeHost: '_bbt-challenge.wreckwright.com' });

    const org = await superDb.organization.findUniqueOrThrow({ where: { id: PUBLISHED_ORG } });
    expect(org).toMatchObject({ domain: 'wreckwright.com', domainVerified: true });
  });

  it('rejects a defender, a missing record, a wrong token and another tenant claiming the same domain', async () => {
    const auth = new StubDnsAuthService(prisma);

    await expect(auth.verifyDomain(DEFENDER, { organizationId: PUBLISHED_ORG, domain: 'wreckwright.com' })).rejects.toThrow(ForbiddenException);

    auth.records = [];
    await expect(auth.verifyDomain(OWNER, { organizationId: OTHER_ORG, domain: 'other-dns.example' })).rejects.toThrow(BadRequestException);
    auth.records = [['bbt-verify=' + '0'.repeat(32)]];
    await expect(auth.verifyDomain(OWNER, { organizationId: OTHER_ORG, domain: 'other-dns.example' })).rejects.toThrow(/did not match/);
    // A token computed for a different organization does not verify this one.
    auth.records = [[auth.computeDomainChallengeToken(PUBLISHED_ORG, 'other-dns.example')]];
    await expect(auth.verifyDomain(OWNER, { organizationId: OTHER_ORG, domain: 'other-dns.example' })).rejects.toThrow(/did not match/);
    expect((await superDb.organization.findUniqueOrThrow({ where: { id: OTHER_ORG } })).domainVerified).toBe(false);

    // Multi-string TXT (chunks joined per record) verifies.
    const token = auth.computeDomainChallengeToken(OTHER_ORG, 'other-dns.example');
    auth.records = [['unrelated'], [token.slice(0, 20), token.slice(20)]];
    await expect(auth.verifyDomain(OWNER, { organizationId: OTHER_ORG, domain: 'other-dns.example' })).resolves.toMatchObject({ verified: true });

    // wreckwright.com is already verified by the published organization: a second tenant gets 409.
    auth.records = [[auth.computeDomainChallengeToken(OTHER_ORG, 'wreckwright.com')]];
    await expect(auth.verifyDomain(OWNER, { organizationId: OTHER_ORG, domain: 'wreckwright.com' })).rejects.toThrow(ConflictException);
    expect((await superDb.organization.findUniqueOrThrow({ where: { id: OTHER_ORG } })).domain).toBe('other-dns.example');
  });
});
