import { BadRequestException, NotFoundException, Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { encryptTotpSecret } from '../auth/totp-encryption.js';
import { matchTotpCounter } from '../auth/totp.util.js';
import { PrismaService } from '../database/prisma.service.js';
import type { ReplaceAuthenticatorDto } from './dto/security.dto.js';
import { consumeAuthBucket } from './rate-buckets.js';
import { consumeRecoveryCode, issueRecoveryCodes } from './recovery-codes.js';

/** A person's own sign-in security: devices, recovery codes and a lost authenticator (gaps G-04, G-13). */
@Injectable()
export class SecurityService {
  constructor(private readonly prisma: PrismaService) {}

  async listSessions(userId: string, currentSessionId: string) {
    const rows = await this.prisma.session.findMany({
      where: { userId, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, userAgent: true, ipAddress: true, createdAt: true, expiresAt: true },
    });
    return rows.map((s) => ({
      id: s.id,
      userAgent: s.userAgent,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      current: s.id === currentSessionId,
    }));
  }

  async endSession(userId: string, sessionId: string): Promise<{ success: true }> {
    const ended = await this.prisma.session.deleteMany({ where: { id: sessionId, userId } });
    if (ended.count !== 1) throw new NotFoundException('That session has already ended.');
    return { success: true };
  }

  async endOtherSessions(userId: string, currentSessionId: string): Promise<{ success: true; ended: number }> {
    const ended = await this.prisma.session.deleteMany({ where: { userId, id: { not: currentSessionId } } });
    return { success: true, ended: ended.count };
  }

  async recoveryCodeStatus(userId: string) {
    const [total, remaining] = await Promise.all([
      this.prisma.userRecoveryCode.count({ where: { userId } }),
      this.prisma.userRecoveryCode.count({ where: { userId, usedAt: null } }),
    ]);
    return { total, remaining };
  }

  /** Needs a fresh authenticator check (the route requires it). Earlier codes stop working. */
  async createRecoveryCodes(userId: string): Promise<{ codes: string[] }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { mfaEnabled: true } });
    if (!user?.mfaEnabled) throw new BadRequestException('Set up an authenticator app first.');
    return { codes: await this.prisma.$transaction((tx) => issueRecoveryCodes(tx, userId)) };
  }

  /**
   * Swaps a lost authenticator for a new one in one step, so the account is never left without one: password,
   * one unused recovery code and a valid code from the new app. Every other session ends and new recovery
   * codes are issued.
   */
  async replaceAuthenticator(userId: string, currentSessionId: string, dto: ReplaceAuthenticatorDto): Promise<{ codes: string[] }> {
    await consumeAuthBucket(this.prisma, 'mfa-replace:user', userId, 5);
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true, mfaEnabled: true } });
    if (!user?.passwordHash || !(await argon2.verify(user.passwordHash, dto.password))) {
      throw new UnauthorizedException('The password is not correct.');
    }
    if (!user.mfaEnabled) throw new BadRequestException('This account has no authenticator yet. Set one up instead.');
    const counter = matchTotpCounter(dto.totpSecret, dto.totpCode);
    if (counter === null) throw new BadRequestException('The code from the new authenticator app is not correct.');

    return this.prisma.$transaction(async (tx) => {
      if (!(await consumeRecoveryCode(tx, userId, dto.recoveryCode))) {
        throw new UnauthorizedException('That recovery code is not valid or was already used.');
      }
      await tx.user.update({ where: { id: userId }, data: { totpSecretCipher: encryptTotpSecret(dto.totpSecret), lastTotpCounter: counter } });
      await tx.session.deleteMany({ where: { userId, id: { not: currentSessionId } } });
      return { codes: await issueRecoveryCodes(tx, userId) };
    });
  }
}
