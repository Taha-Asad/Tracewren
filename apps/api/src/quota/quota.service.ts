import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ActorType, MembershipRole } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { QuotaExceededException, markQuotaPriority0 } from '../database/quota-errors.js';
import { isStepUpMfaFresh } from '../auth/guards/step-up-mfa.guard.js';

/** SRS Section 2.6 constants. */
export const MiB = 1_048_576n;
export const EMERGENCY_GRANT_STEP_BYTES = MiB; // grants are exactly 1 MiB each
export const EMERGENCY_GRANT_MAX_BYTES = 2n * MiB; // +2 MiB per tenant (8 MiB total reserve)
export const CLUSTER_EMERGENCY_BUFFER_BYTES = 20n * MiB;
export const PHYSICAL_DB_WARN_BYTES = 400n * MiB;
export const PHYSICAL_DB_GRANT_CEILING_BYTES = 450n * MiB;
export const PRIORITY0_FLOOR_BYTES = 307_200n;

export interface TenantQuotaUsage {
  organizationId: string;
  intake: { usedBytes: string; quotaBytes: string; newSubmissionCeilingBytes: string; percent: number };
  reserve: { usedBytes: string; quotaBytes: string; priority0FloorStartsAtBytes: string; percent: number; emergencyGrantedBytes: string };
  r2: { usedBytes: string; quotaBytes: string; percent: number };
  warnings: Array<'INTAKE_QUOTA_90_PERCENT' | 'NEW_REPORT_INTAKE_QUOTA_EXCEEDED' | 'SECURITY_RESERVE_80_PERCENT' | 'SECURITY_RESERVE_PRIORITY0_ONLY' | 'READ_ONLY_CAPACITY_LOCK'>;
}

const pct = (used: bigint, quota: bigint) => (quota > 0n ? Math.round(Number((used * 1000n) / quota)) / 10 : 100);

@Injectable()
export class QuotaService {
  private readonly logger = new Logger(QuotaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Current usage and the SRS dashboard warnings (90% intake, 80% reserve, Priority-0 band, read-only lock). */
  async getUsage(organizationId: string): Promise<TenantQuotaUsage> {
    const org = await this.prisma.withTenantContext(organizationId, (tx) =>
      tx.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: {
          dbIntakeBytesUsed: true, dbIntakeQuotaBytes: true, dbReserveBytesUsed: true, dbReserveQuotaBytes: true,
          emergencyReserveGrantedBytes: true, r2UsedBytes: true, storageQuotaBytes: true,
        },
      }),
    );
    const ceiling = (org.dbIntakeQuotaBytes * 95n) / 100n;
    const floorStart = org.dbReserveQuotaBytes - PRIORITY0_FLOOR_BYTES;
    const warnings: TenantQuotaUsage['warnings'] = [];
    if (org.dbIntakeBytesUsed >= ceiling) warnings.push('NEW_REPORT_INTAKE_QUOTA_EXCEEDED');
    else if (org.dbIntakeBytesUsed * 10n >= org.dbIntakeQuotaBytes * 9n) warnings.push('INTAKE_QUOTA_90_PERCENT');
    if (org.dbReserveBytesUsed >= org.dbReserveQuotaBytes) warnings.push('READ_ONLY_CAPACITY_LOCK');
    else if (org.dbReserveBytesUsed >= floorStart) warnings.push('SECURITY_RESERVE_PRIORITY0_ONLY');
    else if (org.dbReserveBytesUsed * 10n >= org.dbReserveQuotaBytes * 8n) warnings.push('SECURITY_RESERVE_80_PERCENT');
    return {
      organizationId,
      intake: {
        usedBytes: String(org.dbIntakeBytesUsed), quotaBytes: String(org.dbIntakeQuotaBytes),
        newSubmissionCeilingBytes: String(ceiling), percent: pct(org.dbIntakeBytesUsed, org.dbIntakeQuotaBytes),
      },
      reserve: {
        usedBytes: String(org.dbReserveBytesUsed), quotaBytes: String(org.dbReserveQuotaBytes),
        priority0FloorStartsAtBytes: String(floorStart), percent: pct(org.dbReserveBytesUsed, org.dbReserveQuotaBytes),
        emergencyGrantedBytes: String(org.emergencyReserveGrantedBytes),
      },
      r2: { usedBytes: String(org.r2UsedBytes), quotaBytes: String(org.storageQuotaBytes), percent: pct(org.r2UsedBytes, org.storageQuotaBytes) },
      warnings,
    };
  }

  /** Physical database size for /api/v1/health (SRS Section 2.6 Bucket C: warn at 400 MiB). */
  async getPhysicalDatabaseBytes(): Promise<bigint> {
    const rows = await this.prisma.$queryRaw<Array<{ bytes: bigint }>>`SELECT pg_database_size(current_database())::bigint AS bytes`;
    return BigInt(rows[0]?.bytes ?? 0);
  }

  /**
   * MFA-verified ORG_OWNER emergency reserve grant: exactly +1 MiB per call, at most +2 MiB per tenant,
   * drawn from the cluster's 20 MiB buffer, refused once the database is physically at 450 MiB.
   * Lock order: cluster_storage_state, then organizations. Audited as a Priority-0 write.
   */
  async grantEmergencyReserve(
    organizationId: string,
    organizationSlug: string,
    actor: { userId: string; role?: string; mfaVerifiedAt?: Date | string | null },
  ) {
    if (actor.role !== MembershipRole.ORG_OWNER) {
      throw new ForbiddenException('Only the organization owner can grant emergency reserve.');
    }
    if (!isStepUpMfaFresh(actor.mfaVerifiedAt)) {
      throw new ForbiddenException({ code: 'MFA_STEP_UP_REQUIRED', message: 'Verify your authenticator code (within 10 minutes) to grant emergency reserve.' });
    }
    const physical = await this.getPhysicalDatabaseBytes();
    if (physical >= PHYSICAL_DB_GRANT_CEILING_BYTES) {
      throw new QuotaExceededException('TENANT_SECURITY_RESERVE_EXHAUSTED', 'The database is physically near its limit, so no emergency reserve can be granted.');
    }

    return this.prisma.withTenantContext(organizationId, async (tx) => {
      await markQuotaPriority0(tx);
      const buffer = await tx.$executeRaw`
        UPDATE bbt_core.cluster_storage_state
           SET emergency_db_buffer_used_bytes = emergency_db_buffer_used_bytes + ${EMERGENCY_GRANT_STEP_BYTES}, updated_at = now()
         WHERE singleton_id = 1 AND emergency_db_buffer_used_bytes + ${EMERGENCY_GRANT_STEP_BYTES} <= ${CLUSTER_EMERGENCY_BUFFER_BYTES}`;
      if (buffer !== 1) {
        throw new QuotaExceededException('TENANT_SECURITY_RESERVE_EXHAUSTED', 'The shared emergency reserve is used up.');
      }
      const granted = await tx.$executeRaw`
        UPDATE bbt_core.organizations
           SET emergency_reserve_granted_bytes = emergency_reserve_granted_bytes + ${EMERGENCY_GRANT_STEP_BYTES},
               db_reserve_quota_bytes = db_reserve_quota_bytes + ${EMERGENCY_GRANT_STEP_BYTES}
         WHERE id = ${organizationId}::uuid
           AND emergency_reserve_granted_bytes + ${EMERGENCY_GRANT_STEP_BYTES} <= ${EMERGENCY_GRANT_MAX_BYTES}`;
      if (granted !== 1) {
        throw new QuotaExceededException('TENANT_SECURITY_RESERVE_EXHAUSTED', 'This organization already has the maximum +2 MiB emergency reserve.');
      }
      const org = await tx.organization.findUniqueOrThrow({
        where: { id: organizationId },
        select: { dbReserveQuotaBytes: true, emergencyReserveGrantedBytes: true },
      });
      await this.audit.appendEvent(
        {
          organizationId,
          organizationSlug,
          actorType: ActorType.USER,
          actorUserId: actor.userId,
          actorRoleCategory: MembershipRole.ORG_OWNER,
          action: 'EMERGENCY_RESERVE_GRANTED',
          targetEntityType: 'ORGANIZATION',
          targetEntityId: organizationId,
        },
        tx,
      );
      this.logger.warn(`Emergency reserve granted for organization [${organizationId}] (now ${org.emergencyReserveGrantedBytes} bytes).`);
      return {
        granted: true,
        grantedBytes: String(EMERGENCY_GRANT_STEP_BYTES),
        emergencyReserveGrantedBytes: String(org.emergencyReserveGrantedBytes),
        dbReserveQuotaBytes: String(org.dbReserveQuotaBytes),
      };
    });
  }
}
