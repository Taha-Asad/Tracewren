import { createHash } from 'node:crypto';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ActorType, MembershipRole } from '@prisma/client';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../database/prisma.service.js';
import type { BannerType } from './banner-image.js';

export interface StoredBanner { contentType: string; bytes: Uint8Array }
interface Caller { userId: string; organizationId: string; organizationSlug: string; role?: string }

/** DEC-049: the picture a company puts at the top of its program page. */
@Injectable()
export class ProgramBannerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Sets the banner, or removes it when there is none. */
  async change(caller: Caller, programId: string, banner: { bytes: Buffer; type: BannerType } | null): Promise<{ success: true; bannerVersion: string | null }> {
    if (caller.role !== MembershipRole.ORG_OWNER && caller.role !== MembershipRole.ORG_ADMIN) {
      throw new ForbiddenException('Organization owner or administrator role is required.');
    }
    const { organizationId } = caller;
    return this.prisma.withTenantContext(organizationId, async (tx) => {
      const program = await tx.program.findFirst({ where: { id: programId, organizationId }, select: { id: true } });
      if (!program) throw new NotFoundException('That program does not exist.');
      const sha256 = banner && createHash('sha256').update(banner.bytes).digest('hex');
      if (banner && sha256) {
        const data = { contentType: banner.type, bytes: new Uint8Array(banner.bytes), sha256, updatedAt: new Date() };
        await tx.programBanner.upsert({ where: { programId }, create: { programId, organizationId, ...data }, update: data });
      } else {
        const gone = await tx.programBanner.deleteMany({ where: { programId, organizationId } });
        if (gone.count === 0) return { success: true, bannerVersion: null };
      }
      await this.audit.appendEvent(
        {
          organizationId,
          organizationSlug: caller.organizationSlug,
          actorType: ActorType.DEFENDER,
          actorUserId: caller.userId,
          actorRoleCategory: caller.role,
          action: banner ? 'PROGRAM_BANNER_SET' : 'PROGRAM_BANNER_REMOVED',
          targetEntityType: 'PROGRAM',
          targetEntityId: programId,
        },
        tx,
      );
      return { success: true, bannerVersion: sha256 ? sha256.slice(0, 16) : null };
    });
  }

  /** For the team, and for researchers whose access to the program was checked before. */
  read(organizationId: string, programId: string): Promise<StoredBanner> {
    return this.prisma.withTenantContext(organizationId, async (tx) => {
      const found = await tx.programBanner.findFirst({ where: { programId, organizationId }, select: { contentType: true, bytes: true } });
      if (!found) throw new NotFoundException('This program has no banner.');
      return found;
    });
  }

  /** For everybody, and only while the program is public. */
  async readPublic(slug: string): Promise<StoredBanner> {
    const rows = await this.prisma.$queryRaw<Array<{ content_type: string; bytes: Uint8Array }>>`
      SELECT content_type, bytes FROM bbt_core.fn_public_program_banner(${slug}, true)`;
    if (!rows[0]) throw new NotFoundException('This program has no banner.');
    return { contentType: rows[0].content_type, bytes: rows[0].bytes };
  }
}
