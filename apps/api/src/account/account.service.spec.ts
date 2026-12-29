import { describe, expect, it, vi, beforeEach } from 'vitest';
import { BadRequestException, ConflictException, HttpException } from '@nestjs/common';
import { createHash } from 'crypto';
import { AccountService } from './account.service.js';

vi.mock('argon2', () => ({ argon2id: 2, hash: vi.fn(async () => '$argon2id$new') }));
vi.mock('../keys/keys.service.js', () => ({ computeOpenPgpV6FingerprintFromArmor: vi.fn(() => 'a'.repeat(64)) }));

const sha = (v: string) => createHash('sha256').update(v).digest('hex');

function makePrisma(bucketCount = 1) {
  const tx = {
    passwordResetToken: { updateMany: vi.fn(), deleteMany: vi.fn() },
    user: { update: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    session: { deleteMany: vi.fn(), create: vi.fn() },
    userKey: { findUnique: vi.fn(), create: vi.fn() },
  };
  const prisma = {
    $queryRawUnsafe: vi.fn(async () => [{ attempt_count: bucketCount, retry_after_seconds: 30 }]),
    user: { findUnique: vi.fn() },
    passwordResetToken: { findUnique: vi.fn(), deleteMany: vi.fn(() => 'del'), create: vi.fn(() => 'create') },
    $transaction: vi.fn(async (arg: unknown) => (typeof arg === 'function' ? (arg as (t: typeof tx) => unknown)(tx) : arg)),
  };
  return { prisma, tx };
}

describe('AccountService (FR-1.3b / SCR-09)', () => {
  const email = { sendTemplatedMail: vi.fn(async () => true) };
  beforeEach(() => email.sendTemplatedMail.mockClear());

  it('answers the same for unknown addresses and emails a link holding a token whose hash alone is stored', async () => {
    const { prisma } = makePrisma();
    const svc = new AccountService(prisma as never, email as never);
    prisma.user.findUnique.mockResolvedValueOnce(null);
    expect(await svc.requestPasswordReset('Nobody@Example.com', '1.2.3.4')).toEqual({ accepted: true });
    expect(email.sendTemplatedMail).not.toHaveBeenCalled();

    prisma.user.findUnique.mockResolvedValueOnce({ id: 'u-1', passwordHash: 'h' });
    expect(await svc.requestPasswordReset('alex@example.com', '1.2.3.4')).toEqual({ accepted: true });
    const { tokenHash, expiresAt } = (prisma.passwordResetToken.create.mock.calls as any)[0][0].data;
    const link: string = (email.sendTemplatedMail.mock.calls as any)[0][0].templateData.link;
    const raw = new URL(link).searchParams.get('token')!;
    expect(raw).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash).toBe(sha(raw));
    expect(tokenHash).not.toBe(raw);
    expect(expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(30 * 60 * 1000);
    expect(prisma.passwordResetToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u-1', usedAt: null } });
  });

  it('rate-limits reset requests', async () => {
    const { prisma } = makePrisma(11);
    const svc = new AccountService(prisma as never, email as never);
    await expect(svc.requestPasswordReset('alex@example.com', '1.2.3.4')).rejects.toBeInstanceOf(HttpException);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('consumes a valid token once, sets the hash and deletes every session', async () => {
    const { prisma, tx } = makePrisma();
    const svc = new AccountService(prisma as never, email as never);
    const token = 'b'.repeat(64);
    prisma.passwordResetToken.findUnique.mockResolvedValue({ userId: 'u-1', usedAt: null, expiresAt: new Date(Date.now() + 60_000) });
    tx.passwordResetToken.updateMany.mockResolvedValueOnce({ count: 1 });
    await svc.confirmPasswordReset({ token, newPassword: 'correct horse battery' }, '1.2.3.4');
    expect(tx.passwordResetToken.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tokenHash: sha(token), usedAt: null }) }));
    expect(tx.user.update).toHaveBeenCalledWith({ where: { id: 'u-1' }, data: { passwordHash: '$argon2id$new' } });
    expect(tx.session.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u-1' } });

    // A racing second use loses the conditional update.
    tx.passwordResetToken.updateMany.mockResolvedValueOnce({ count: 0 });
    tx.user.update.mockClear();
    await expect(svc.confirmPasswordReset({ token, newPassword: 'correct horse battery' }, '1.2.3.4')).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('refuses used, expired and unknown tokens before hashing anything', async () => {
    const { prisma, tx } = makePrisma();
    const svc = new AccountService(prisma as never, email as never);
    for (const row of [null, { userId: 'u', usedAt: new Date(), expiresAt: new Date(Date.now() + 1000) }, { userId: 'u', usedAt: null, expiresAt: new Date(Date.now() - 1) }]) {
      prisma.passwordResetToken.findUnique.mockResolvedValueOnce(row);
      await expect(svc.confirmPasswordReset({ token: 'c'.repeat(64), newPassword: 'correct horse battery' }, 'ip')).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(tx.session.deleteMany).not.toHaveBeenCalled();
  });

  it('registers a researcher with their public key and a session, and refuses duplicates and mismatched fingerprints', async () => {
    const { prisma, tx } = makePrisma();
    const svc = new AccountService(prisma as never, email as never);
    const dto = { email: 'Alex@Example.com', password: 'correct horse battery', publicKeyArmor: 'ARMOR', fingerprint: 'A'.repeat(64) };
    tx.user.findUnique.mockResolvedValueOnce(null);
    tx.userKey.findUnique.mockResolvedValueOnce(null);
    tx.user.create.mockResolvedValueOnce({ id: 'u-9', email: 'alex@example.com', fullName: null, mfaEnabled: false, avatarUrl: null, createdAt: new Date() });
    const out = await svc.registerResearcher(dto, 'ua', 'ip');
    expect(out.memberships).toEqual([]);
    expect(tx.user.create.mock.calls[0][0].data).toMatchObject({ email: 'alex@example.com', passwordHash: '$argon2id$new' });
    expect(tx.userKey.create).toHaveBeenCalledWith({ data: { userId: 'u-9', publicKeyArmor: 'ARMOR', fingerprint: 'a'.repeat(64), isActive: true } });
    expect(tx.session.create.mock.calls[0][0].data.tokenHash).toBe(sha(out.token));

    tx.user.findUnique.mockResolvedValueOnce({ id: 'u-9' });
    await expect(svc.registerResearcher(dto, 'ua', 'ip')).rejects.toBeInstanceOf(ConflictException);
    await expect(svc.registerResearcher({ ...dto, fingerprint: 'f'.repeat(64) }, 'ua', 'ip')).rejects.toBeInstanceOf(BadRequestException);
  });
});
