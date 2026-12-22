import { Body, Controller, ForbiddenException, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import type { Request } from 'express';
import { CurrentOrganization } from '../auth/decorators/current-org.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { PrismaService } from '../database/prisma.service.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { ResearcherService } from './researcher.service.js';

export class DecideCreditDto {
  @IsBoolean()
  publish!: boolean;
}

/** Public thanks (G-25): the researcher asks and picks the name, an owner or administrator publishes it. */
@Controller('v1')
export class CreditController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly researcher: ResearcherService,
  ) {}

  @Public()
  @Get('public/programs/:slug/acknowledgments')
  async list(@Param('slug') slug: string) {
    const rows = await this.prisma.$queryRaw<Array<{ display_name: string; acknowledged_at: Date }>>`
      SELECT display_name, acknowledged_at FROM bbt_core.fn_public_program_acknowledgments(${slug})`;
    return rows.map((r) => ({ name: r.display_name, acknowledgedAt: r.acknowledged_at.toISOString() }));
  }

  @Post('reports/:id/credit')
  @UseGuards(SessionAuthGuard, TenantScopeGuard)
  @HttpCode(HttpStatus.OK)
  decide(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentOrganization() org: { id: string; slug: string },
    @CurrentUser('id') userId: string,
    @Req() req: Request,
    @Body() dto: DecideCreditDto,
  ) {
    const role = (req as any).activeMembership?.role;
    if (role !== 'ORG_OWNER' && role !== 'ORG_ADMIN') {
      throw new ForbiddenException('Only an owner or administrator can publish a public thank you.');
    }
    return this.researcher.decideCredit(org.id, org.slug, userId, id, dto.publish);
  }
}
