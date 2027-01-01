import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { BadRequestException, ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { generateTotpCode } from './totp.util.js';
import { encryptTotpSecret } from './totp-encryption.js';
import { createAuthServiceMockPrisma } from '../../test/setup/auth-service-mock.js';

describe('AuthService (onboarding, domain verification, TOTP enrollment)', () => {
  let authService: AuthService;
  let mockPrisma: any;

  beforeEach(() => {
    vi.stubEnv('TOTP_ENCRYPTION_KEY', Buffer.alloc(32, 7).toString('base64'));
    mockPrisma = createAuthServiceMockPrisma();
    authService = new AuthService(mockPrisma);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('completeOnboarding', () => {
    it('should complete onboarding successfully for an organization owner', async () => {
      const orgId = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
      const mockMembership = {
        userId: 'u-1',
        organizationId: orgId,
        role: 'ORG_OWNER',
        user: { mfaEnabled: true, totpSecretCipher: encryptTotpSecret('JBSWY3DPEHPK3PXP') },
        organization: { id: orgId, name: 'Acme', slug: 'acme' },
      };
      mockPrisma.userMembership.findUnique.mockResolvedValue(mockMembership);

      const completedAt = new Date();
      mockPrisma.organization.update.mockResolvedValue({
        id: orgId,
        name: 'Acme',
        slug: 'acme',
        domain: 'acme.com',
        domainVerified: true,
        onboardingCompletedAt: completedAt,
      });

      const result = await authService.completeOnboarding('u-1', {
        organizationId: orgId,
        domain: 'acme.com',
      });

      expect(result.success).toBe(true);
      expect(result.organization.onboardingCompletedAt).toBe(completedAt.toISOString());
      expect(result.organization.domainVerified).toBe(true);
      expect(mockPrisma.organization.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: orgId },
          data: expect.objectContaining({
            domain: 'acme.com',
          }),
        }),
      );
    });

    it('refuses a second completion before it writes anything, so it cannot swap the domain or the recovery key', async () => {
      const orgId = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
      mockPrisma.program.updateMany = vi.fn();
      mockPrisma.userMembership.findUnique.mockResolvedValue({
        userId: 'u-1',
        organizationId: orgId,
        role: 'ORG_ADMIN',
        user: { mfaEnabled: false, totpSecretCipher: null },
        organization: { id: orgId, name: 'Acme', slug: 'acme', onboardingCompletedAt: new Date() },
      });
      const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

      await expect(
        authService.completeOnboarding('u-1', {
          organizationId: orgId,
          domain: 'victim.example',
          totpSecret: secret,
          totpCode: generateTotpCode(secret),
        }),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.user.updateMany).not.toHaveBeenCalled();
      expect(mockPrisma.organization.updateMany).not.toHaveBeenCalled();
      expect(mockPrisma.organization.update).not.toHaveBeenCalled();
      expect(mockPrisma.program.updateMany).not.toHaveBeenCalled();
    });

    it('refuses the slower of two completions that both saw setup as open', async () => {
      const orgId = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
      mockPrisma.userMembership.findUnique.mockResolvedValue({
        userId: 'u-1',
        organizationId: orgId,
        role: 'ORG_ADMIN',
        organization: { id: orgId, name: 'Acme', slug: 'acme', onboardingCompletedAt: null },
      });
      mockPrisma.organization.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        authService.completeOnboarding('u-1', { organizationId: orgId, domain: 'victim.example' }),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.organization.update).not.toHaveBeenCalled();
    });

    it('should throw ForbiddenException if user has no membership or insufficient role', async () => {
      const orgId = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
      mockPrisma.userMembership.findUnique.mockResolvedValueOnce(null);

      await expect(
        authService.completeOnboarding('u-ghost', {
          organizationId: orgId,
        }),
      ).rejects.toThrow(ForbiddenException);

      mockPrisma.userMembership.findUnique.mockResolvedValueOnce({
        userId: 'u-guest',
        organizationId: orgId,
        role: 'ORG_MEMBER',
      });

      await expect(
        authService.completeOnboarding('u-guest', {
          organizationId: orgId,
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('verifyDomain', () => {
    it('should confirm multi-string DNS TXT challenge and update organization domainVerified to true', async () => {
      const orgId = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
      const expectedToken = authService.computeDomainChallengeToken(orgId, 'acme-corp.com');
      const resolveSpy = vi
        .spyOn(authService as any, 'resolveDnsTxt')
        // Simulate RFC 1035 multi-string TXT chunk splitting across >255-byte boundaries
        .mockResolvedValue([[expectedToken.slice(0, 12), expectedToken.slice(12)]]);

      mockPrisma.userMembership.findUnique.mockResolvedValue({
        userId: 'u-1',
        organizationId: orgId,
        role: 'ORG_OWNER',
      });
      mockPrisma.organization.update.mockResolvedValue({
        id: orgId,
        domain: 'acme-corp.com',
        domainVerified: true,
      });

      const result = await authService.verifyDomain('u-1', {
        organizationId: orgId,
        domain: 'ACME-CORP.COM  ',
      });

      expect(resolveSpy).toHaveBeenCalledWith('_bbt-challenge.acme-corp.com');
      expect(result.verified).toBe(true);
      expect(result.domain).toBe('acme-corp.com');
      expect(result.challengeHost).toBe('_bbt-challenge.acme-corp.com');
      // The write runs inside the organization's own tenant context (FORCE RLS).
      expect(mockPrisma.withTenantContext).toHaveBeenLastCalledWith(orgId, expect.any(Function));
      expect(mockPrisma.organization.updateMany).toHaveBeenCalledWith({
        where: { id: orgId },
        data: { domain: 'acme-corp.com', domainVerified: true },
      });
    });

    it('fails closed when the verified write matches no row, and reports a domain already claimed elsewhere as 409', async () => {
      const orgId = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
      mockPrisma.userMembership.findUnique.mockResolvedValue({ userId: 'u-1', organizationId: orgId, role: 'ORG_OWNER' });
      const token = authService.computeDomainChallengeToken(orgId, 'acme-corp.com');
      vi.spyOn(authService as any, 'resolveDnsTxt').mockResolvedValue([[token]]);

      mockPrisma.organization.updateMany.mockResolvedValueOnce({ count: 0 });
      await expect(authService.verifyDomain('u-1', { organizationId: orgId, domain: 'acme-corp.com' })).rejects.toThrow(ForbiddenException);

      const { Prisma } = await import('@prisma/client');
      mockPrisma.organization.updateMany.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' }),
      );
      await expect(authService.verifyDomain('u-1', { organizationId: orgId, domain: 'acme-corp.com' })).rejects.toThrow(ConflictException);
    });

    it('should fail closed when DNS TXT lookup fails, mismatches, or domain is invalid', async () => {
      const orgId = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
      mockPrisma.userMembership.findUnique.mockResolvedValue({
        userId: 'u-1',
        organizationId: orgId,
        role: 'ORG_OWNER',
      });

      await expect(
        authService.verifyDomain('u-1', { organizationId: orgId, domain: 'not a domain!' }),
      ).rejects.toThrow(BadRequestException);

      vi.spyOn(authService as any, 'resolveDnsTxt').mockRejectedValueOnce(new Error('ENOTFOUND'));
      await expect(
        authService.verifyDomain('u-1', { organizationId: orgId, domain: 'acme-corp.com' }),
      ).rejects.toThrow(/DNS TXT lookup failed/i);

      vi.spyOn(authService as any, 'resolveDnsTxt').mockResolvedValueOnce([['bbt-verify=wrong']]);
      await expect(
        authService.verifyDomain('u-1', { organizationId: orgId, domain: 'acme-corp.com' }),
      ).rejects.toThrow(/did not match expected token/i);

      expect(mockPrisma.organization.updateMany).not.toHaveBeenCalled();
    });

    it('should throw ForbiddenException if user is not an owner or admin', async () => {
      const orgId = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
      mockPrisma.userMembership.findUnique.mockResolvedValue(null);

      await expect(
        authService.verifyDomain('u-ghost', {
          organizationId: orgId,
          domain: 'acme.com',
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('enrollTotp (BYP-005 Step-2 MFA)', () => {
    it('verifies a fresh 6-digit TOTP code and persists encrypted secret + monotonic counter atomically', async () => {
      const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
      const code = generateTotpCode(secret);
      mockPrisma.user.findUnique.mockResolvedValue({ mfaEnabled: false });
      mockPrisma.user.updateMany.mockResolvedValue({ count: 1 });

      const res = await authService.enrollTotp('u-1', { totpSecret: secret, totpCode: code });
      expect(res.enrolled).toBe(true);
      expect(res.mfaEnabled).toBe(true);
      expect(mockPrisma.user.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 'u-1',
            mfaEnabled: false,
            OR: [{ lastTotpCounter: null }, { lastTotpCounter: { lt: expect.any(Number) } }],
          }),
          data: expect.objectContaining({
            mfaEnabled: true,
            lastTotpCounter: expect.any(Number),
          }),
        }),
      );
    });

    it('rejects MFA re-enrollment when mfaEnabled is already true', async () => {
      const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
      const code = generateTotpCode(secret);
      mockPrisma.user.findUnique.mockResolvedValue({ mfaEnabled: true });

      await expect(
        authService.enrollTotp('u-1', { totpSecret: secret, totpCode: code }),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.user.updateMany).not.toHaveBeenCalled();
    });

    it('rejects replayed or older TOTP counter when monotonic updateMany updates 0 rows', async () => {
      const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
      const code = generateTotpCode(secret);
      mockPrisma.user.findUnique.mockResolvedValue({ mfaEnabled: false });
      mockPrisma.user.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        authService.enrollTotp('u-1', { totpSecret: secret, totpCode: code }),
      ).rejects.toThrow(/already been used/i);
    });

    it('rejects invalid 6-digit TOTP code during Step-2 enrollment', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ mfaEnabled: false });
      await expect(
        authService.enrollTotp('u-1', { totpSecret: 'JBSWY3DPEHPK3PXP', totpCode: '000000' }),
      ).rejects.toThrow(UnauthorizedException);
      expect(mockPrisma.user.updateMany).not.toHaveBeenCalled();
    });
  });
});
