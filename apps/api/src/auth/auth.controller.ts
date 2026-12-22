import {
  Body,
  Controller,
  Get,
  Headers,
  HttpException,
  HttpCode,
  HttpStatus,
  Ip,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service.js';
import { RegisterWorkspaceDto } from './dto/register-workspace.dto.js';
import { CreateWorkspaceDto } from './dto/create-workspace.dto.js';
import { CompleteOnboardingDto } from './dto/complete-onboarding.dto.js';
import { EnrollTotpDto } from './dto/enroll-totp.dto.js';
import { StepUpMfaDto } from './dto/step-up-mfa.dto.js';
import { VerifyDomainDto } from './dto/verify-domain.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { Public } from './decorators/public.decorator.js';
import { Roles } from './decorators/roles.decorator.js';
import { ProgramRoles } from './decorators/program-roles.decorator.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { CurrentOrganization } from './decorators/current-org.decorator.js';
import { SessionAuthGuard } from './guards/session-auth.guard.js';
import { RolesGuard } from './guards/roles.guard.js';
import { ProgramRolesGuard } from './guards/program-roles.guard.js';
import { MembershipRole, ProgramDefenderRole } from '@prisma/client';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /**
   * Public Endpoint: Provisions a new multi-tenant organization workspace,
   * assigns the creator as ORG_OWNER, and issues a 30-day session token.
   */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('register-organization')
  @HttpCode(HttpStatus.CREATED)
  async registerOrganization(
    @Body() dto: RegisterWorkspaceDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Ip() ipAddress: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.registerWorkspace(dto, userAgent, ipAddress);

    // Set secure HTTP-only session cookie
    res.cookie('caulvyn_session', result.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      expires: new Date(result.expiresAt),
    });

    return result;
  }

  /**
   * Authenticated Endpoint: Provisions a new organization workspace for the currently logged-in user.
   */
  @UseGuards(SessionAuthGuard)
  @Post('create-workspace')
  @HttpCode(HttpStatus.CREATED)
  async createWorkspace(
    @CurrentUser() user: any,
    @Body() dto: CreateWorkspaceDto,
  ) {
    return this.authService.createWorkspaceForUser(user.id, dto);
  }

  /**
   * Authenticated Endpoint: Enrolls and persists encrypted TOTP MFA at onboarding Step 2 (BYP-005).
   */
  @UseGuards(SessionAuthGuard)
  @Post('enroll-totp')
  @HttpCode(HttpStatus.OK)
  async enrollTotp(
    @CurrentUser() user: any,
    @Body() dto: EnrollTotpDto,
    @Req() req?: Request,
  ) {
    return this.authService.enrollTotp(user.id, dto, (req as any)?.session?.id);
  }

  /**
   * Authenticated Endpoint (FR-1.3c): Verifies a fresh 6-digit TOTP code and refreshes the
   * 10-minute step-up MFA window on the caller's active session.
   */
  @UseGuards(SessionAuthGuard)
  @Post('mfa/step-up')
  @HttpCode(HttpStatus.OK)
  async verifyStepUpMfa(
    @CurrentUser() user: any,
    @Req() req: Request,
    @Body() dto: StepUpMfaDto,
  ) {
    const sessionId = (req as any).session?.id as string | undefined;
    return this.authService.verifyStepUpMfa(user.id, sessionId, dto.totpCode);
  }

  /**
   * Authenticated Endpoint: Completes multi-step onboarding wizard and activates workspace.
   */
  @UseGuards(SessionAuthGuard)
  @Post('complete-onboarding')
  @HttpCode(HttpStatus.OK)
  async completeOnboarding(
    @CurrentUser() user: any,
    @Body() dto: CompleteOnboardingDto,
  ) {
    return this.authService.completeOnboarding(user.id, dto);
  }

  /**
   * Authenticated Endpoint: Verifies domain DNS TXT challenge for onboarding step 3.
   */
  @UseGuards(SessionAuthGuard)
  @Post('verify-domain')
  @HttpCode(HttpStatus.OK)
  async verifyDomain(
    @CurrentUser() user: any,
    @Body() dto: VerifyDomainDto,
  ) {
    return this.authService.verifyDomain(user.id, dto);
  }

  /**
   * Public Endpoint: Authenticates user credentials via Argon2id.
   * If step-up MFA is configured, requires 6-digit TOTP code.
   */
  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Ip() ipAddress: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    let result: Awaited<ReturnType<AuthService['login']>>;
    try {
      result = await this.authService.login(dto, userAgent, ipAddress);
    } catch (error) {
      if (error instanceof HttpException) {
        const body = error.getResponse();
        if (typeof body === 'object' && body !== null && 'retryAfterSeconds' in body) {
          res.setHeader('Retry-After', String((body as { retryAfterSeconds: number }).retryAfterSeconds));
        }
      }
      throw error;
    }

    if ('token' in result) {
      res.cookie('caulvyn_session', result.token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        expires: new Date(result.expiresAt),
      });
    }

    return result;
  }

  /**
   * Authenticated Endpoint: Terminates the active session and clears the cookie.
   */
  @UseGuards(SessionAuthGuard)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const authHeader = req.headers?.authorization;
    const bearerToken =
      typeof authHeader === 'string' && /^bearer\s+/i.test(authHeader)
        ? authHeader.replace(/^bearer\s+/i, '').trim()
        : '';
    const cookieToken =
      typeof (req as any).cookies?.caulvyn_session === 'string'
        ? (req as any).cookies.caulvyn_session.trim()
        : '';
    const rawToken = bearerToken || cookieToken;

    if (rawToken) {
      await this.authService.logout(rawToken);
    }

    res.clearCookie('caulvyn_session', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
    });
    return { success: true, message: 'Logged out successfully.' };
  }

  /**
   * Authenticated Endpoint: Retrieves the current caller profile, organizations, and roles.
   */
  @UseGuards(SessionAuthGuard)
  @Get('me')
  async getMe(@CurrentUser() user: any) {
    return this.authService.getCurrentUserProfile(user.id);
  }

  /**
   * RBAC Protected Endpoint (Organization-Level):
   * Strictly gated to ORG_OWNER and ORG_ADMIN roles.
   */
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles(MembershipRole.ORG_OWNER, MembershipRole.ORG_ADMIN)
  @Get('organization-admin-check')
  async checkOrgAdminClearance(
    @CurrentUser() user: any,
    @CurrentOrganization() org: any,
    @Req() req?: any,
  ) {
    return {
      authorized: true,
      role: req?.activeMembership?.role ?? (user as any)?.activeMembership?.role,
      organization: org?.name,
      message: 'Clearance verified for organization management and privileged operations.',
    };
  }

  /**
   * RBAC Protected Endpoint (Program-Level):
   * Strictly gated to LEAD_TRIAGER, TRIAGER, and REVIEWER roles.
   */
  @UseGuards(SessionAuthGuard, ProgramRolesGuard)
  @ProgramRoles(
    ProgramDefenderRole.LEAD_TRIAGER,
    ProgramDefenderRole.TRIAGER,
    ProgramDefenderRole.REVIEWER,
  )
  @Get('triage-clearance-check')
  async checkTriageClearance(
    @CurrentUser() user: any,
    @Req() req: any,
  ) {
    return {
      authorized: true,
      triageRole: req.activeProgramAssignment?.role,
      message: 'Clearance verified for vulnerability triage and review.',
    };
  }
}
