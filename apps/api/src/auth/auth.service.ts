import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { resolveTxt } from 'node:dns/promises';
import { Prisma } from '@prisma/client';
import { computeOpenPgpV6FingerprintFromArmor } from '../keys/keys.service.js';
import { hydrateUserTenantsForAuth } from './auth-tenant-hydration.helper.js';
import { applyProgramSetup } from '../programs/program-setup.js';
import { defaultPolicyFor } from './default-policy.js';
import { recordConsent, requireConsent } from '../account/legal.js';
import { clearAuthBucket, consumeAuthBucket } from '../account/rate-buckets.js';
import { consumeRecoveryCode } from '../account/recovery-codes.js';
import { loadUserTenantGraph } from './user-tenant-graph.helper.js';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { RegisterWorkspaceDto } from './dto/register-workspace.dto.js';
import { CreateWorkspaceDto } from './dto/create-workspace.dto.js';
import { CompleteOnboardingDto } from './dto/complete-onboarding.dto.js';
import { EnrollTotpDto } from './dto/enroll-totp.dto.js';
import { VerifyDomainDto } from './dto/verify-domain.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { decryptTotpSecret, encryptTotpSecret } from './totp-encryption.js';
import { isValidTotpSecret, matchTotpCounter } from './totp.util.js';
import {
  AuthSessionResponse,
  MfaRequiredResponse,
  UserSummary,
  OrganizationMembershipSummary,
  ProgramAssignmentSummary,
} from './dto/auth-response.dto.js';

// Pre-computed constant-time dummy hash to prevent user enumeration via timing discrepancies
const DUMMY_ARGON2_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$dGVzdHNhbHQxMjM0NTY3OA$9v9n3UqHqWcO2iH7Z0vJ2A';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  private readonly audit: AuditService;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() audit?: AuditService,
  ) {
    this.audit = audit ?? new AuditService(prisma);
  }

  /**
   * Registers a new organization workspace, owner user, root membership,
   * default public program, and initial session inside an atomic transaction.
   */
  async registerWorkspace(
    dto: RegisterWorkspaceDto,
    userAgent?: string,
    ipAddress?: string,
  ): Promise<AuthSessionResponse> {
    const resolvedOrgName = (dto.orgName || dto.organizationName || '').trim();
    const resolvedSlug = (dto.slug || dto.organizationSlug || '').toLowerCase().trim();

    if (!resolvedOrgName || resolvedOrgName.length < 2) {
      throw new BadRequestException('Organization name is required and must be at least 2 characters.');
    }

    if (!resolvedSlug || resolvedSlug.length < 2) {
      throw new BadRequestException('Workspace URL slug is required and must be at least 2 characters.');
    }

    const normalizedEmail = dto.email.toLowerCase().trim();
    const normalizedSlug = resolvedSlug;
    const normalizedDomain = dto.domain ? dto.domain.toLowerCase().trim() : null;

    // 1. Verify uniqueness invariants
    const [existingUser, existingOrgSlug, existingOrgDomain] = await Promise.all([
      this.prisma.user.findUnique({ where: { email: normalizedEmail } }),
      this.prisma.organization.findUnique({ where: { slug: normalizedSlug } }),
      normalizedDomain
        ? this.prisma.organization.findUnique({ where: { domain: normalizedDomain } })
        : Promise.resolve(null),
    ]);

    if (existingUser) {
      throw new ConflictException('An account with this work email address already exists.');
    }

    if (existingOrgSlug) {
      throw new ConflictException(
        `Workspace slug "${normalizedSlug}" is already taken. Please choose another URL identifier.`,
      );
    }

    if (existingOrgDomain) {
      throw new ConflictException(
        `Security domain "${normalizedDomain}" is already registered to another organization.`,
      );
    }

    const enrollmentCounter =
      dto.totpSecret && dto.totpCode ? matchTotpCounter(dto.totpSecret, dto.totpCode) : null;
    if (!dto.totpSecret || !dto.totpCode || enrollmentCounter === null) {
      throw new BadRequestException('A valid authenticator code is required to enroll the organization owner.');
    }

    // 2. Hash master passphrase using secure Argon2id parameters
    const passwordHash = await argon2.hash(dto.password, {
      type: argon2.argon2id,
      memoryCost: 65536, // 64 MiB
      timeCost: 3,
      parallelism: 4,
    });

    // 3. Generate initial session token
    const rawSessionToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawSessionToken).digest('hex');
    const sessionExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000); // 30 days initial session

    const consents = requireConsent(dto);

    // 4. Execute atomic creation transaction
    const result = await this.prisma.$transaction(async (tx) => {
      // a. Create User
      const user = await tx.user.create({
        data: {
          email: normalizedEmail,
          passwordHash,
          fullName: dto.fullName?.trim() || null,
          mfaEnabled: true,
          totpSecretCipher: encryptTotpSecret(dto.totpSecret!),
          lastTotpCounter: enrollmentCounter,
        },
      });

      await recordConsent(tx, user.id, consents);

      // b. Pre-generate organization ID and satisfy PostgreSQL RLS tenant isolation policy
      const orgId = randomUUID();
      try {
        await (tx as any).$executeRawUnsafe?.(`SELECT set_config('app.current_tenant_id', '${orgId}', true)`);
      } catch {
        // Fallback for mock environments / in-memory DBs
      }

      // Create Organization
      const organization = await tx.organization.create({
        data: {
          id: orgId,
          name: resolvedOrgName,
          slug: normalizedSlug,
          domain: normalizedDomain,
          domainVerified: false,
          planTier: 'FREE_PILOT',
          maxPrograms: 1,
          maxSeats: 5,
          storageQuotaBytes: BigInt(1073741824), // 1.0 GiB
        },
      });

      // c. Create Root UserMembership (ORG_OWNER)
      const membership = await tx.userMembership.create({
        data: {
          userId: user.id,
          organizationId: organization.id,
          role: 'ORG_OWNER',
        },
      });

      // d. Create Initial Public Program
      const program = await tx.program.create({
        data: {
          organizationId: organization.id,
          name: `${resolvedOrgName} Security Program`,
          slug: normalizedSlug,
          visibility: 'PUBLIC',
          recipientSetVersion: 1,
          recoveryPublicKey: dto.recoveryPublicKey || 'PENDING_BROWSER_KEY_GENERATION',
          policyMarkdown: defaultPolicyFor(resolvedOrgName, normalizedDomain || `${resolvedSlug}.com`),
        },
      });

      // e. Assign Owner as Lead Triager in Program
      await tx.programDefender.create({
        data: {
          organizationId: organization.id,
          programId: program.id,
          userId: user.id,
          role: 'LEAD_TRIAGER',
        },
      });

      // f. First entry of the audit ledger, chained and signed like every later one (FR-8.5)
      await this.audit.appendEvent(
        {
          organizationId: organization.id,
          organizationSlug: organization.slug,
          actorType: 'USER',
          actorUserId: user.id,
          action: 'WORKSPACE_PROVISIONED',
          targetEntityType: 'ORGANIZATION',
          targetEntityId: organization.id,
        },
        tx,
      );

      // h. Create Active Session
      const session = await tx.session.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt: sessionExpiresAt,
          userAgent: userAgent || null,
          ipAddress: ipAddress || null,
          mfaVerifiedAt: new Date(), // The owner has just proven the authenticator (FR-1.3c).
        },
      });

      return { user, organization, membership, program, session };
    }, { maxWait: 10000, timeout: 25000 });

    this.logger.log(
      `Provisioned workspace [${result.organization.slug}] with owner [${result.user.email}].`,
    );

    return {
      success: true,
      user: {
        id: result.user.id,
        email: result.user.email,
        fullName: result.user.fullName,
        mfaEnabled: result.user.mfaEnabled,
        avatarUrl: result.user.avatarUrl,
        createdAt: result.user.createdAt.toISOString(),
      },
      memberships: [
        {
          organizationId: result.organization.id,
          organizationName: result.organization.name,
          organizationSlug: result.organization.slug,
          role: result.membership.role,
          domain: result.organization.domain,
          domainVerified: result.organization.domainVerified,
          onboardingCompletedAt: result.organization.onboardingCompletedAt?.toISOString() || null,
        },
      ],
      assignedPrograms: [
        {
          programId: result.program.id,
          programSlug: result.program.slug,
          role: 'LEAD_TRIAGER',
        },
      ],
      token: rawSessionToken,
      expiresAt: sessionExpiresAt.toISOString(),
    };
  }

  /**
   * Provisions a new organization workspace for an already authenticated user.
   */
  async createWorkspaceForUser(
    userId: string,
    dto: CreateWorkspaceDto,
  ): Promise<OrganizationMembershipSummary> {
    const resolvedOrgName = (dto.orgName || dto.organizationName || '').trim();
    const resolvedSlug = (dto.slug || dto.organizationSlug || '').toLowerCase().trim();

    if (!resolvedOrgName || resolvedOrgName.length < 2) {
      throw new BadRequestException('Organization name is required and must be at least 2 characters.');
    }

    if (!resolvedSlug || resolvedSlug.length < 2) {
      throw new BadRequestException('Workspace URL slug is required and must be at least 2 characters.');
    }

    const normalizedSlug = resolvedSlug;
    const normalizedDomain = dto.domain ? dto.domain.toLowerCase().trim() : null;

    // Verify uniqueness invariants
    const [existingOrgSlug, existingOrgDomain, user] = await Promise.all([
      this.prisma.organization.findUnique({ where: { slug: normalizedSlug } }),
      normalizedDomain
        ? this.prisma.organization.findUnique({ where: { domain: normalizedDomain } })
        : Promise.resolve(null),
      this.prisma.user.findUnique({ where: { id: userId } }),
    ]);

    if (!user) {
      throw new UnauthorizedException('Authenticated user not found.');
    }

    if (existingOrgSlug) {
      throw new ConflictException(`Workspace slug "${normalizedSlug}" is already taken.`);
    }

    if (existingOrgDomain) {
      throw new ConflictException(`Domain "${normalizedDomain}" is already registered.`);
    }

    // Execute atomic creation transaction
    const result = await this.prisma.$transaction(
      async (tx) => {
        const orgId = randomUUID();
        try {
          await (tx as any).$executeRawUnsafe?.(`SELECT set_config('app.current_tenant_id', '${orgId}', true)`);
        } catch {
          // Fallback for mock environments / in-memory DBs
        }

        const organization = await tx.organization.create({
          data: {
            id: orgId,
            name: resolvedOrgName,
            slug: normalizedSlug,
            domain: normalizedDomain,
            domainVerified: false,
            planTier: 'FREE_PILOT',
            maxPrograms: 1,
            maxSeats: 5,
            storageQuotaBytes: BigInt(1073741824), // 1.0 GiB
          },
        });

        const membership = await tx.userMembership.create({
          data: {
            userId: user.id,
            organizationId: organization.id,
            role: 'ORG_OWNER',
          },
        });

        const program = await tx.program.create({
          data: {
            organizationId: organization.id,
            name: `${resolvedOrgName} Security Program`,
            slug: normalizedSlug,
            visibility: 'PUBLIC',
            recipientSetVersion: 1,
            recoveryPublicKey: 'PENDING_BROWSER_KEY_GENERATION',
            policyMarkdown: defaultPolicyFor(resolvedOrgName, normalizedDomain || `${resolvedSlug}.com`),
          },
        });

        await tx.programDefender.create({
          data: {
            organizationId: organization.id,
            programId: program.id,
            userId: user.id,
            role: 'LEAD_TRIAGER',
          },
        });

        await this.audit.appendEvent(
          {
            organizationId: organization.id,
            organizationSlug: organization.slug,
            actorType: 'USER',
            actorUserId: user.id,
            action: 'WORKSPACE_PROVISIONED',
            targetEntityType: 'ORGANIZATION',
            targetEntityId: organization.id,
          },
          tx,
        );

        return { organization, membership };
      },
      { maxWait: 10000, timeout: 25000 },
    );

    this.logger.log(
      `User [${user.email}] created new workspace [${result.organization.slug}].`,
    );

    return {
      organizationId: result.organization.id,
      organizationName: result.organization.name,
      organizationSlug: result.organization.slug,
      role: result.membership.role,
      domain: result.organization.domain,
      domainVerified: result.organization.domainVerified,
      onboardingCompletedAt: result.organization.onboardingCompletedAt?.toISOString() || null,
    };
  }

  /**
   * Authenticates an existing user via password and optional TOTP MFA.
   * Defends against timing attacks by computing a dummy hash if the user does not exist.
   */
  async login(
    dto: LoginDto,
    userAgent?: string,
    ipAddress?: string,
  ): Promise<AuthSessionResponse | MfaRequiredResponse> {
    const normalizedEmail = dto.email.toLowerCase().trim();
    const hasPassword = typeof dto.password === 'string' && dto.password.length > 0;
    const hasTotp = typeof dto.totpCode === 'string' && dto.totpCode.trim().length > 0;

    if (!hasPassword) {
      throw new UnauthorizedException('Password is required.');
    }

    const accountHash = this.loginBucketHash('account', normalizedEmail);
    const ipHash = this.loginBucketHash('ip', ipAddress || 'unknown');
    // Count the attempt atomically BEFORE checking credentials so concurrent bursts cannot slip past the cap.
    await this.consumeLoginAttempt(accountHash, ipHash);

    // 1. Find user by email (avoid joining FORCE RLS tenant tables before tenant context is set)
    const user = await this.prisma.user.findUnique({ where: { email: normalizedEmail } });

    // 2. Neutralize user enumeration timing discrepancy
    if (!user || !user.passwordHash) {
      if (hasPassword && dto.password) {
        try {
          await argon2.verify(DUMMY_ARGON2_HASH, dto.password);
        } catch {
          // Suppress timing verification failure
        }
      }
      throw new UnauthorizedException('Invalid email or password.');
    }

    // 3. Verify Argon2id password hash
    const isPasswordValid = await argon2.verify(user.passwordHash, dto.password!);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid email or password.');
    }

    // 4. Check Step-Up MFA TOTP if enabled on account
    if (user.mfaEnabled) {
      if (!user.totpSecretCipher) {
        throw new UnauthorizedException('Invalid 6-digit authenticator configuration.');
      }
      let totpSecret: string;
      try {
        totpSecret = decryptTotpSecret(user.totpSecretCipher);
      } catch {
        throw new UnauthorizedException('Invalid 6-digit authenticator configuration.');
      }
      if (dto.recoveryCode) {
        // A lost phone (G-04): one unused recovery code stands in for the authenticator, once.
        if (!(await consumeRecoveryCode(this.prisma, user.id, dto.recoveryCode))) {
          throw new UnauthorizedException('That recovery code is not valid or was already used.');
        }
      } else if (!hasTotp || !dto.totpCode) {
        // Password was valid; do not penalize the legitimate step-1 MFA prompt.
        await this.refundLoginAttempt(accountHash, ipHash);
        return {
          success: false,
          mfaRequired: true,
          message: 'Step-up TOTP MFA required for this account. Please enter your 6-digit code.',
        };
      } else {
        const matchedCounter = matchTotpCounter(totpSecret, dto.totpCode);
        if (matchedCounter === null) {
          throw new UnauthorizedException('Invalid 6-digit TOTP authenticator code.');
        }
        const consumed = await this.prisma.$executeRawUnsafe(
          `UPDATE bbt_core.users SET last_totp_counter = $1 WHERE id = $2::uuid AND (last_totp_counter IS NULL OR last_totp_counter < $1)`,
          matchedCounter,
          user.id,
        );
        if (consumed !== 1) {
          throw new UnauthorizedException('Invalid 6-digit TOTP authenticator code.');
        }
      }
    }

    // 5. Generate secure CSPRNG session token
    const rawSessionToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawSessionToken).digest('hex');

    const ttlDays = dto.rememberMe ? 30 : 1;
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

    await this.prisma.session.create({
      data: {
        userId: user.id,
        tokenHash,
        expiresAt,
        userAgent: userAgent || null,
        ipAddress: ipAddress || null,
      },
    });
    await this.prisma.$executeRawUnsafe(
      `DELETE FROM bbt_core.auth_login_attempt_buckets WHERE key_hash = $1`,
      accountHash,
    );
    await this.refundLoginAttempt(ipHash);

    // user_memberships is FORCE RLS (own rows via app.current_user_id); read it in user context.
    const activeMemberships = await this.prisma.withUserContext(user.id, (tx) =>
      tx.userMembership.findMany({ where: { userId: user.id, status: 'ACTIVE' } }),
    );
    const { memberships, assignedPrograms } = await hydrateUserTenantsForAuth(this.prisma, {
      ...user,
      memberships: activeMemberships,
    } as any);

    return {
      success: true,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        mfaEnabled: user.mfaEnabled,
        avatarUrl: user.avatarUrl,
        createdAt: user.createdAt.toISOString(),
      },
      memberships,
      assignedPrograms,
      token: rawSessionToken,
      expiresAt: expiresAt.toISOString(),
    };
  }

  private loginBucketHash(scope: string, value: string): string {
    return createHash('sha256').update(`login:${scope}:${value}`).digest('hex');
  }

  /** Gives back one counted attempt in each bucket, for an attempt that turned out not to be a wrong guess. */
  private async refundLoginAttempt(...keyHashes: string[]): Promise<void> {
    for (const keyHash of keyHashes) {
      await this.prisma.$executeRawUnsafe(
        `UPDATE bbt_core.auth_login_attempt_buckets SET attempt_count = GREATEST(0, attempt_count - 1), updated_at = now() WHERE key_hash = $1`,
        keyHash,
      );
    }
  }

  /**
   * Counts the attempt before any credential is read. The address comes first: once it is blocked it must not
   * reach the account buckets, or one blocked address could lock any number of accounts.
   */
  private async consumeLoginAttempt(accountHash: string, ipHash: string): Promise<void> {
    await this.countLoginAttempt(ipHash, 20);
    try {
      await this.countLoginAttempt(accountHash, 5);
    } catch (error) {
      // Retrying a locked account is not a guess, so it must not use up a shared address's allowance.
      await this.refundLoginAttempt(ipHash);
      throw error;
    }
  }

  private async countLoginAttempt(keyHash: string, limit: number): Promise<void> {
    const rows = await this.prisma.$queryRawUnsafe<Array<{ attempt_count: number; retry_after_seconds: number }>>(
      `INSERT INTO bbt_core.auth_login_attempt_buckets (key_hash, attempt_count, window_started_at, updated_at) VALUES ($1, 1, now(), now()) ON CONFLICT (key_hash) DO UPDATE SET attempt_count = CASE WHEN bbt_core.auth_login_attempt_buckets.window_started_at <= now() - interval '15 minutes' THEN 1 ELSE bbt_core.auth_login_attempt_buckets.attempt_count + 1 END, window_started_at = CASE WHEN bbt_core.auth_login_attempt_buckets.window_started_at <= now() - interval '15 minutes' THEN now() ELSE bbt_core.auth_login_attempt_buckets.window_started_at END, updated_at = now() RETURNING attempt_count, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (window_started_at + interval '15 minutes' - now()))))::int AS retry_after_seconds`,
      keyHash,
    );
    if (Number(rows[0]?.attempt_count ?? 0) > limit) {
      throw new HttpException(
        { message: 'Too many login attempts. Please retry later.', retryAfterSeconds: Number(rows[0]?.retry_after_seconds ?? 1) },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /**
   * Terminates an active session token.
   */
  async logout(rawToken: string): Promise<{ success: boolean; message: string }> {
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    try {
      await this.prisma.session.deleteMany({ where: { tokenHash } });
    } catch {
      // Suppress database cleanup failure
    }
    return { success: true, message: 'Logged out successfully.' };
  }

  /**
   * Returns current authenticated user profile and memberships.
   */
  async getCurrentUserProfile(userId: string): Promise<{
    user: UserSummary;
    memberships: OrganizationMembershipSummary[];
    assignedPrograms: ProgramAssignmentSummary[];
  }> {
    // RLS-safe: memberships in user context, organizations/programs in each tenant context.
    const graph = await loadUserTenantGraph(this.prisma, userId, { includeInactiveMemberships: true });
    const user = graph ? { ...graph.user, memberships: graph.memberships, assignedPrograms: graph.assignedPrograms } : null;

    if (!user) {
      throw new UnauthorizedException('User profile not found.');
    }

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        mfaEnabled: user.mfaEnabled,
        avatarUrl: user.avatarUrl,
        createdAt: user.createdAt.toISOString(),
      },
      memberships: user.memberships.map((m) => ({
        organizationId: m.organizationId,
        organizationName: m.organization.name,
        organizationSlug: m.organization.slug,
        role: m.role,
        domain: m.organization.domain,
        domainVerified: m.organization.domainVerified,
        onboardingCompletedAt: m.organization.onboardingCompletedAt?.toISOString() || null,
      })),
      assignedPrograms: user.assignedPrograms.map((p) => ({
        programId: p.programId,
        programSlug: p.program.slug,
        role: p.role,
      })),
    };
  }

  /**
   * Completes the multi-step onboarding wizard for an organization,
   * setting onboardingCompletedAt and activating the workspace perimeter.
   * Works once per organization: afterwards the recovery key and program change only through their own
   * routes, which ask for a fresh authenticator check (FR-1.3c, FR-3.8), and the domain only with a new DNS proof.
   */
  async completeOnboarding(
    userId: string,
    dto: CompleteOnboardingDto,
  ): Promise<{
    success: true;
    message: string;
    organization: OrganizationMembershipSummary;
  }> {
    // FORCE RLS: user_memberships + organizations are read inside the target tenant context.
    const membership = await this.prisma.withTenantContext(dto.organizationId, (tx) => tx.userMembership.findUnique({
      where: {
        organizationId_userId: {
          organizationId: dto.organizationId,
          userId,
        },
      },
      include: {
        organization: true,
        user: { select: { mfaEnabled: true, totpSecretCipher: true } },
      },
    }));

    if (
      !membership ||
      (membership.status && membership.status !== 'ACTIVE') ||
      (membership.role !== 'ORG_OWNER' && membership.role !== 'ORG_ADMIN')
    ) {
      throw new ForbiddenException(
        'Only active organization owners or administrators can complete security onboarding.',
      );
    }

    const alreadyCompleted = () =>
      new ConflictException('Setup is already finished for this workspace.');
    if (membership.organization?.onboardingCompletedAt) throw alreadyCompleted();

    if (Boolean(dto.totpSecret) !== Boolean(dto.totpCode)) {
      throw new BadRequestException('Both TOTP secret and verification code are required for MFA enrollment.');
    }

    if (dto.totpSecret && dto.totpCode) {
      if (membership.user?.mfaEnabled) {
        throw new ConflictException(
          'Authenticator MFA is already enrolled for this account. Re-enrollment is not permitted.',
        );
      }
      const matchedCounter = matchTotpCounter(dto.totpSecret, dto.totpCode);
      if (matchedCounter === null) {
        throw new UnauthorizedException('Invalid 6-digit authenticator verification code.');
      }
      const updated = await this.prisma.user.updateMany({
        where: {
          id: userId,
          mfaEnabled: false,
          OR: [{ lastTotpCounter: null }, { lastTotpCounter: { lt: matchedCounter } }],
        },
        data: {
          mfaEnabled: true,
          totpSecretCipher: encryptTotpSecret(dto.totpSecret),
          lastTotpCounter: matchedCounter,
        },
      });
      if (updated.count !== 1) {
        throw new UnauthorizedException('Authenticator code has already been used or MFA is already enrolled.');
      }
    } else if (membership.role === 'ORG_OWNER' && !this.hasValidStoredTotpSecret(membership.user)) {
      throw new BadRequestException('Organization owner must complete TOTP enrollment before finishing onboarding.');
    }

    const cleanRecoveryKey = dto.recoveryPublicKey?.trim();
    if (cleanRecoveryKey) {
      computeOpenPgpV6FingerprintFromArmor(cleanRecoveryKey);
    }
    const cleanDomain = dto.domain?.toLowerCase().trim();
    const updatedOrg = await this.prisma.withTenantContext(dto.organizationId, async (tx) => {
      // The conditional update lets only one of two simultaneous requests through.
      const claimed = await tx.organization.updateMany({
        where: { id: dto.organizationId, onboardingCompletedAt: null },
        data: { onboardingCompletedAt: new Date() },
      });
      if (claimed.count !== 1) throw alreadyCompleted();
      if (cleanDomain) {
        // The DNS proof belongs to the domain it was made for, so another domain starts unproven.
        await tx.organization.updateMany({
          where: { id: dto.organizationId, OR: [{ domain: null }, { domain: { not: cleanDomain } }] },
          data: { domainVerified: false },
        });
      }
      if (cleanRecoveryKey) {
        await tx.program.updateMany({
          where: { organizationId: dto.organizationId },
          data: { recoveryPublicKey: cleanRecoveryKey },
        });
      }
      await applyProgramSetup(tx, dto.organizationId, dto);
      return tx.organization.update({
        where: { id: dto.organizationId },
        data: cleanDomain ? { domain: cleanDomain } : {},
      });
    });

    this.logger.log(
      `Onboarding completed for workspace [${updatedOrg.slug}] by user [${userId}].`,
    );

    return {
      success: true,
      message: 'Organization onboarding completed and workspace perimeter activated.',
      organization: {
        organizationId: updatedOrg.id,
        organizationName: updatedOrg.name,
        organizationSlug: updatedOrg.slug,
        role: membership.role,
        domain: updatedOrg.domain,
        domainVerified: updatedOrg.domainVerified,
        onboardingCompletedAt: updatedOrg.onboardingCompletedAt?.toISOString() || null,
      },
    };
  }

  /**
   * Step-2 Onboarding / Security Settings: Verifies a fresh 6-digit TOTP code and persists
   * the AES-256-GCM encrypted secret + monotonic counter immediately (prevents >90s Step-7 expiry).
   */
  async enrollTotp(
    userId: string,
    dto: EnrollTotpDto,
    sessionId?: string,
  ): Promise<{
    enrolled: true;
    mfaEnabled: true;
    message: string;
  }> {
    const existingUser = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { mfaEnabled: true },
    });
    if (existingUser?.mfaEnabled) {
      throw new ConflictException(
        'Authenticator MFA is already enrolled for this account. Re-enrollment is not permitted.',
      );
    }

    const matchedCounter = matchTotpCounter(dto.totpSecret, dto.totpCode);
    if (matchedCounter === null) {
      throw new UnauthorizedException('Invalid 6-digit authenticator verification code.');
    }

    const updated = await this.prisma.user.updateMany({
      where: {
        id: userId,
        mfaEnabled: false,
        OR: [{ lastTotpCounter: null }, { lastTotpCounter: { lt: matchedCounter } }],
      },
      data: {
        mfaEnabled: true,
        totpSecretCipher: encryptTotpSecret(dto.totpSecret),
        lastTotpCounter: matchedCounter,
      },
    });
    if (updated.count !== 1) {
      throw new UnauthorizedException('Authenticator code has already been used or MFA is already enrolled.');
    }

    // The code was checked a moment ago, so this session counts as freshly verified (FR-1.3c).
    if (sessionId) await this.prisma.session.update({ where: { id: sessionId }, data: { mfaVerifiedAt: new Date() } });
    this.logger.log(`TOTP MFA enrolled for user [${userId}].`);

    return {
      enrolled: true,
      mfaEnabled: true,
      message: 'Authenticator app verified and encrypted TOTP secret saved.',
    };
  }

  /** Computes the deterministic tenant-bound DNS TXT challenge token for `_bbt-challenge.<domain>`. */
  computeDomainChallengeToken(organizationId: string, domain: string): string {
    const cleanDomain = domain.toLowerCase().trim();
    const digest = createHash('sha256')
      .update(`bbt-dns-challenge:${organizationId}:${cleanDomain}`)
      .digest('hex')
      .slice(0, 32);
    return `bbt-verify=${digest}`;
  }

  /** Overridable DNS TXT lookup wrapper for deterministic testing. */
  protected resolveDnsTxt(hostname: string): Promise<string[][]> {
    return resolveTxt(hostname);
  }

  /**
   * Executes live DNS TXT challenge verification on `_bbt-challenge.<domain>` (FR-2.5 / BYP-004).
   * Joins multi-string (>255-byte) TXT chunks per RR and fails closed when missing or mismatched.
   */
  async verifyDomain(
    userId: string,
    dto: VerifyDomainDto,
  ): Promise<{
    verified: true;
    domain: string;
    challengeHost: string;
    checkedAt: string;
    message: string;
  }> {
    const membership = await this.prisma.withTenantContext(dto.organizationId, (tx) => tx.userMembership.findUnique({
      where: {
        organizationId_userId: {
          organizationId: dto.organizationId,
          userId,
        },
      },
    }));

    if (
      !membership ||
      (membership.status && membership.status !== 'ACTIVE') ||
      (membership.role !== 'ORG_OWNER' && membership.role !== 'ORG_ADMIN')
    ) {
      throw new ForbiddenException(
        'Only active organization owners or administrators can verify domain proof.',
      );
    }

    const cleanDomain = dto.domain.toLowerCase().trim();
    if (!/^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(cleanDomain)) {
      throw new BadRequestException('Domain must be a valid fully qualified domain name.');
    }

    const challengeHost = `_bbt-challenge.${cleanDomain}`;
    const expectedToken = this.computeDomainChallengeToken(dto.organizationId, cleanDomain);

    let records: string[][];
    try {
      records = await this.resolveDnsTxt(challengeHost);
    } catch {
      throw new BadRequestException(
        `DNS TXT lookup failed for ${challengeHost}. Publish TXT record "${expectedToken}" and retry.`,
      );
    }

    const matched = records.some((chunks) => chunks.join('').trim() === expectedToken);
    if (!matched) {
      throw new BadRequestException(
        `DNS TXT record on ${challengeHost} did not match expected token "${expectedToken}".`,
      );
    }

    // FORCE RLS: the organization row is only visible inside its own tenant context.
    try {
      const updated = await this.prisma.withTenantContext(dto.organizationId, (tx) =>
        tx.organization.updateMany({
          where: { id: dto.organizationId },
          data: { domain: cleanDomain, domainVerified: true },
        }),
      );
      if (updated.count !== 1) {
        throw new ForbiddenException('Organization is not available for domain verification.');
      }
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictException(`${cleanDomain} is already verified by another organization.`);
      }
      throw err;
    }

    return {
      verified: true,
      domain: cleanDomain,
      challengeHost,
      checkedAt: new Date().toISOString(),
      message: `Domain proof confirmed for ${cleanDomain}. DNS challenge matches.`,
    };
  }

  /** Verifies a fresh 6-digit TOTP code, advances lastTotpCounter monotonically, and refreshes 10-min step-up MFA (FR-1.3c). */
  async verifyStepUpMfa(
    userId: string,
    sessionId: string | undefined,
    totpCode: string,
  ): Promise<{ verified: true; mfaVerifiedAt: string; expiresAt: string }> {
    if (!sessionId) throw new UnauthorizedException('Active session is required for step-up MFA.');
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { mfaEnabled: true, totpSecretCipher: true },
    });
    if (!user?.mfaEnabled || !user.totpSecretCipher) {
      throw new ForbiddenException('TOTP MFA must be enrolled before step-up verification.');
    }
    // Counted for the person, not the session or address, and before the code is checked, so parallel guesses count too.
    await consumeAuthBucket(this.prisma, 'mfa-step-up:user', userId, 5);
    let secret: string;
    try {
      secret = decryptTotpSecret(user.totpSecretCipher);
    } catch {
      throw new UnauthorizedException('Unable to verify stored authenticator credential.');
    }
    const matchedCounter = matchTotpCounter(secret, totpCode);
    if (matchedCounter === null) throw new UnauthorizedException('Invalid 6-digit authenticator verification code.');
    const updated = await this.prisma.user.updateMany({
      where: { id: userId, OR: [{ lastTotpCounter: null }, { lastTotpCounter: { lt: matchedCounter } }] },
      data: { lastTotpCounter: matchedCounter },
    });
    if (updated.count !== 1) {
      throw new UnauthorizedException('Authenticator code has already been used. Wait for the next 30-second code.');
    }
    await clearAuthBucket(this.prisma, 'mfa-step-up:user', userId);
    const verifiedAt = new Date();
    await this.prisma.session.update({ where: { id: sessionId }, data: { mfaVerifiedAt: verifiedAt } });
    return {
      verified: true,
      mfaVerifiedAt: verifiedAt.toISOString(),
      expiresAt: new Date(verifiedAt.getTime() + 10 * 60 * 1000).toISOString(),
    };
  }

  private hasValidStoredTotpSecret(user: { mfaEnabled: boolean; totpSecretCipher: string | null }): boolean {
    if (!user.mfaEnabled || !user.totpSecretCipher) return false;
    try {
      return isValidTotpSecret(decryptTotpSecret(user.totpSecretCipher));
    } catch {
      return false;
    }
  }
}
