import { waitUntil } from '@vercel/functions';
import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../database/prisma.service.js';
import { EmailService } from '../email/email.service.js';
import { computeOpenPgpV6FingerprintFromArmor } from '../keys/keys.service.js';
import type { ConfirmPasswordResetDto, RegisterResearcherDto } from './dto/account.dto.js';
import { recordConsent, requireConsent } from './legal.js';
import { consumeAuthBucket } from './rate-buckets.js';

const RESET_TTL_MS = 30 * 60 * 1000;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const ARGON2_OPTIONS = { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 4 } as const;
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class AccountService {
  private readonly logger = new Logger(AccountService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
  ) {}

  /**
   * FR-1.3b / SCR-09: emails a single-use, 30-minute reset link. The answer is the same whether or not the
   * address has an account, and the email is sent after the response so timing does not reveal it either.
   */
  async requestPasswordReset(rawEmail: string, ipAddress: string): Promise<{ accepted: true }> {
    const email = rawEmail.toLowerCase().trim();
    await consumeAuthBucket(this.prisma, 'reset:ip', ipAddress || 'unknown', 10);
    await consumeAuthBucket(this.prisma, 'reset:account', email, 3);

    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true, passwordHash: true } });
    if (!user?.passwordHash) return { accepted: true };

    const rawToken = randomBytes(32).toString('hex');
    await this.prisma.$transaction([
      // Only the newest link works.
      this.prisma.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } }),
      this.prisma.passwordResetToken.create({
        data: { userId: user.id, tokenHash: sha256(rawToken), expiresAt: new Date(Date.now() + RESET_TTL_MS) },
      }),
    ]);

    const link = `${(process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '')}/auth/reset-password?token=${rawToken}`;
    const sending = this.email
      .sendTemplatedMail({
        to: email,
        subject: 'Reset your BugBountyTracker password',
        text: `Someone asked to reset the password for this account. If it was you, open this link within 30 minutes:\n\n${link}\n\nIf it was not you, ignore this email; your password stays the same.`,
        templateName: 'password-reset',
        templateData: { subject: 'Reset your password', link },
      })
      .catch((err: unknown) => this.logger.error(`Password reset email failed: ${err instanceof Error ? err.message : String(err)}`));
    // Vercel may freeze the function once it has answered; this keeps it awake until the email is out. Elsewhere it does nothing.
    waitUntil(sending);
    return { accepted: true };
  }

  /** FR-1.3b: consumes the token once, sets the new Argon2id hash and deletes every session of the user. */
  async confirmPasswordReset(dto: ConfirmPasswordResetDto, ipAddress: string): Promise<{ success: true }> {
    await consumeAuthBucket(this.prisma, 'reset-confirm:ip', ipAddress || 'unknown', 20);
    const tokenHash = sha256(dto.token);
    const invalid = () => new BadRequestException('This reset link is invalid or has expired. Ask for a new one.');
    const pending = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash }, select: { userId: true, usedAt: true, expiresAt: true } });
    if (!pending || pending.usedAt || pending.expiresAt <= new Date()) throw invalid();

    const passwordHash = await argon2.hash(dto.newPassword, ARGON2_OPTIONS);
    await this.prisma.$transaction(async (tx) => {
      // The conditional update makes the token single-use even when two requests race.
      const claimed = await tx.passwordResetToken.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: new Date() } },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) throw invalid();
      await tx.user.update({ where: { id: pending.userId }, data: { passwordHash } });
      await tx.session.deleteMany({ where: { userId: pending.userId } });
      await tx.passwordResetToken.deleteMany({ where: { userId: pending.userId, usedAt: null } });
    });
    return { success: true };
  }

  /**
   * SCR-09 /auth/register: creates a researcher account with no organization membership, its public key
   * (generated in the browser; the private key never reaches the server) and a first session, in one transaction.
   */
  async registerResearcher(dto: RegisterResearcherDto, userAgent: string | undefined, ipAddress: string) {
    await consumeAuthBucket(this.prisma, 'register:ip', ipAddress || 'unknown', 10);
    const email = dto.email.toLowerCase().trim();
    const fingerprint = dto.fingerprint.toLowerCase();
    let computed: string;
    try {
      computed = computeOpenPgpV6FingerprintFromArmor(dto.publicKeyArmor);
    } catch {
      throw new BadRequestException('The public key is not a valid OpenPGP v6 key.');
    }
    if (computed !== fingerprint) throw new BadRequestException('The fingerprint does not match the public key.');

    const consents = requireConsent(dto);
    const passwordHash = await argon2.hash(dto.password, ARGON2_OPTIONS);
    const rawToken = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    const user = await this.prisma.$transaction(async (tx) => {
      if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
        throw new ConflictException('An account with this email already exists. Sign in or reset the password.');
      }
      if (await tx.userKey.findUnique({ where: { fingerprint }, select: { id: true } })) {
        throw new ConflictException('This key is already registered to an account. Generate a new one.');
      }
      const created = await tx.user.create({
        data: { email, passwordHash, fullName: dto.fullName?.trim() || null },
        select: { id: true, email: true, fullName: true, mfaEnabled: true, avatarUrl: true, createdAt: true },
      });
      await recordConsent(tx, created.id, consents);
      await tx.userKey.create({ data: { userId: created.id, publicKeyArmor: dto.publicKeyArmor.trim(), fingerprint, isActive: true } });
      await tx.session.create({
        data: { userId: created.id, tokenHash: sha256(rawToken), expiresAt, userAgent: userAgent || null, ipAddress: ipAddress || null },
      });
      return created;
    });
    return {
      success: true as const,
      user: { ...user, createdAt: user.createdAt.toISOString() },
      memberships: [],
      assignedPrograms: [],
      token: rawToken,
      expiresAt: expiresAt.toISOString(),
    };
  }
}
