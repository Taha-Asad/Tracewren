import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { KeysService } from './keys.service.js';
import { KeyLifecycleService } from './key-lifecycle.service.js';
import { RegisterUserKeyDto } from './dto/register-user-key.dto.js';
import { RewrapReportDto, RotateRecoveryKeyDto } from './dto/key-lifecycle.dto.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { SessionAuthGuard } from '../auth/guards/session-auth.guard.js';
import { StepUpMfaGuard } from '../auth/guards/step-up-mfa.guard.js';
import { TenantScopeGuard } from '../tenant-scope.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { CurrentOrganization } from '../auth/decorators/current-org.decorator.js';

@Controller('v1')
export class KeysController {
  constructor(
    private readonly keysService: KeysService,
    private readonly keyLifecycleService: KeyLifecycleService,
  ) {}

  @UseGuards(SessionAuthGuard)
  @Post('keys')
  @HttpCode(HttpStatus.CREATED)
  registerKey(@CurrentUser('id') userId: string, @Body() dto: RegisterUserKeyDto) {
    return this.keysService.registerUserKey(userId, dto);
  }

  @UseGuards(SessionAuthGuard)
  @Get('keys')
  listKeys(@CurrentUser('id') userId: string) {
    return this.keysService.listUserKeys(userId);
  }

  @UseGuards(SessionAuthGuard, StepUpMfaGuard)
  @Post('keys/:keyId/revoke')
  @HttpCode(HttpStatus.OK)
  revokeKey(
    @CurrentUser('id') userId: string,
    @Param('keyId', new ParseUUIDPipe()) keyId: string,
    @Req() req: Request,
  ) {
    // FR-3.8a (3): the key leaves every report it could read, in every organization the user belongs to.
    const memberships = ((req as any).user?.memberships ?? []) as Array<{ organizationId?: string }>;
    const organizationIds = memberships.map((m) => m.organizationId).filter((id): id is string => typeof id === 'string');
    return this.keyLifecycleService.revokeUserKey(userId, keyId, organizationIds);
  }

  @Public()
  @Get('programs/:slug/pgp-key.asc')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  getProgramKeyring(@Param('slug') slug: string) {
    return this.keysService.getProgramPublicKeyringArmor(slug);
  }

  /** The keys a team member seals a message, note or file to. Works for private programs too. */
  @UseGuards(SessionAuthGuard, TenantScopeGuard)
  @Get('reports/:id/keyring')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  getReportKeyring(@Param('id', new ParseUUIDPipe()) id: string, @CurrentOrganization('id') orgId: string) {
    return this.keysService.getReportKeyringArmor(orgId, id);
  }

  @UseGuards(SessionAuthGuard, TenantScopeGuard)
  @Get('reports/:id/secure')
  getRecipientScopedReport(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentOrganization('id') orgId: string,
    @CurrentUser('id') userId: string,
    @Req() req: Request,
  ) {
    const role = (req as any).activeMembership?.role;
    return this.keysService.getRecipientScopedReport(id, orgId, userId, role);
  }

  /** FR-3.7: Offboard defender, bump recipientSetVersion, revoke REPORT_RECIPIENT rows. */
  @UseGuards(SessionAuthGuard, TenantScopeGuard, StepUpMfaGuard)
  @Post('programs/:programId/defenders/:defenderId/offboard')
  @HttpCode(HttpStatus.OK)
  offboardDefender(
    @Param('programId', new ParseUUIDPipe()) programId: string,
    @Param('defenderId', new ParseUUIDPipe()) defenderId: string,
    @CurrentOrganization('id') orgId: string,
    @CurrentUser('id') userId: string,
    @Req() req: Request,
  ) {
    const role = (req as any).activeMembership?.role;
    return this.keyLifecycleService.offboardProgramDefender(orgId, programId, defenderId, userId, role);
  }

  /** FR-3.8: Rotate offline Master Recovery Public Key (ORG_OWNER + Step-Up MFA). */
  @UseGuards(SessionAuthGuard, TenantScopeGuard, StepUpMfaGuard)
  @Post('programs/:programId/recovery-key/rotate')
  @HttpCode(HttpStatus.OK)
  rotateRecoveryKey(
    @Param('programId', new ParseUUIDPipe()) programId: string,
    @CurrentOrganization('id') orgId: string,
    @CurrentUser('id') userId: string,
    @Req() req: Request,
    @Body() dto: RotateRecoveryKeyDto,
  ) {
    const role = (req as any).activeMembership?.role;
    return this.keyLifecycleService.rotateProgramRecoveryKey(orgId, programId, userId, role, dto);
  }

  /** FR-3.8b: reports still encrypted for an older recipient set in the active organization. */
  @UseGuards(SessionAuthGuard, TenantScopeGuard)
  @Get('rewrap/pending')
  listPendingRewraps(@CurrentOrganization('id') orgId: string, @CurrentUser('id') userId: string, @Req() req: Request) {
    const role = (req as any).activeMembership?.role;
    return this.keyLifecycleService.listPendingRewraps(orgId, userId, role);
  }

  /** FR-3.8b: every ciphertext of one report plus the current recipient keys, for a defender with a key binding. */
  @UseGuards(SessionAuthGuard, TenantScopeGuard)
  @Get('reports/:id/rewrap-inventory')
  getRewrapInventory(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentOrganization('id') orgId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.keyLifecycleService.getRewrapInventory(orgId, id, userId);
  }

  /** FR-3.7 / FR-3.8: Persist client-re-wrapped report & discussion ciphertexts for current recipientSetVersion. */
  @UseGuards(SessionAuthGuard, TenantScopeGuard)
  @Post('reports/:id/rewrap')
  @HttpCode(HttpStatus.OK)
  rewrapReport(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentOrganization('id') orgId: string,
    @CurrentUser('id') userId: string,
    @Req() req: Request,
    @Body() dto: RewrapReportDto,
  ) {
    const role = (req as any).activeMembership?.role;
    return this.keyLifecycleService.rewrapReportKeys(orgId, id, userId, role, dto);
  }
}
