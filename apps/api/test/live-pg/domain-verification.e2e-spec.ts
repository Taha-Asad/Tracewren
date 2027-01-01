/**
 * Live DNS domain verification (FR-2.5 / BYP-004) under FORCE RLS. Run by test/live-pg/run-live-pg.sh.
 * AuthService connects as `bbt_live_app` (bbt_app_runtime). The first test sends a real DNS query through
 * Node's resolver to a DNS server on 127.0.0.1, so it does not depend on what a public zone holds today.
 */
import { createSocket, type Socket } from 'node:dgram';
import { getServers, setServers } from 'node:dns/promises';
import { syncBuiltinESMExports } from 'node:module';
import type { AddressInfo } from 'node:net';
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

/** Answers every query with one TXT record, sent as two strings, and notes the names it was asked for. */
async function startTxtServer(txt: string, asked: string[]): Promise<Socket> {
  const socket = createSocket('udp4');
  socket.on('message', (query, from) => {
    const labels: string[] = [];
    let at = 12;
    while (query[at]) {
      labels.push(query.toString('ascii', at + 1, at + 1 + query[at]));
      at += query[at] + 1;
    }
    asked.push(labels.join('.').toLowerCase());
    const header = Buffer.from(query.subarray(0, 12));
    header.writeUInt16BE(0x8180, 2); // a response without an error
    header.writeUInt16BE(1, 6); // one answer
    header.writeUInt32BE(0, 8); // no authority or additional records
    const parts = [txt.slice(0, 20), txt.slice(20)].map((p) => Buffer.concat([Buffer.from([p.length]), Buffer.from(p)]));
    const data = Buffer.concat(parts);
    // Name (pointer to the question), type TXT, class IN, TTL 0, data length
    const answer = Buffer.from([0xc0, 0x0c, 0, 16, 0, 1, 0, 0, 0, 0, 0, data.length]);
    socket.send(Buffer.concat([header, query.subarray(12, at + 5), answer, data]), from.port, from.address);
  });
  await new Promise<void>((ready) => socket.bind(0, '127.0.0.1', ready));
  return socket;
}

/** Points Node's default resolver at the given servers, also for modules that imported `resolveTxt` by name. */
function useDnsServers(servers: string[]): void {
  setServers(servers);
  syncBuiltinESMExports();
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

  it('verifies a published challenge through the real DNS resolver and persists it under RLS', async () => {
    const auth = new AuthService(prisma);
    const token = auth.computeDomainChallengeToken(PUBLISHED_ORG, 'wreckwright.com');
    expect(token).toBe('bbt-verify=50fd05269fbd4a7747dc6f03e4738b4d');

    const asked: string[] = [];
    const dns = await startTxtServer(token, asked);
    const usualServers = getServers();
    try {
      useDnsServers([`127.0.0.1:${(dns.address() as AddressInfo).port}`]);
      const res = await auth.verifyDomain(OWNER, { organizationId: PUBLISHED_ORG, domain: 'WreckWright.com ' });
      expect(res).toMatchObject({ verified: true, domain: 'wreckwright.com', challengeHost: '_bbt-challenge.wreckwright.com' });
      expect(asked).toContain('_bbt-challenge.wreckwright.com');
    } finally {
      useDnsServers(usualServers);
      dns.close();
    }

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
