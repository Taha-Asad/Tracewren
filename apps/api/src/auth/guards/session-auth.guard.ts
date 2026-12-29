import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../database/prisma.service.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';

import { loadUserTenantGraph } from '../user-tenant-graph.helper.js';

/**
 * The one place a session credential is read from a request. A `Bearer` Authorization
 * header (scheme matched case-insensitively) wins over the `caulvyn_session` cookie.
 * Handlers that need the raw token (e.g. the in-database preimage proof in
 * HunterReportsController) must call this so they see the same credential the guard checked.
 */
export function extractSessionToken(request: any): string | null {
  const authHeader = request?.headers?.authorization;
  if (authHeader && typeof authHeader === 'string' && /^bearer\s+/i.test(authHeader)) {
    const bearerToken = authHeader.replace(/^bearer\s+/i, '').trim();
    if (bearerToken.length > 0) {
      return bearerToken;
    }
  }

  const cookie = request?.cookies?.caulvyn_session;
  if (typeof cookie === 'string' && cookie.trim().length > 0) {
    return cookie.trim();
  }

  return null;
}

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const token = extractSessionToken(request);

    if (!token) {
      throw new UnauthorizedException('Authentication session token is required.');
    }

    const tokenHash = createHash('sha256').update(token).digest('hex');

    // sessions/users have no RLS; tenant tables are read through loadUserTenantGraph so
    // FORCE RLS on user_memberships, organizations, programs and program_defenders holds.
    const session = await this.prisma.session.findUnique({ where: { tokenHash } });

    if (!session) {
      throw new UnauthorizedException('Session token is invalid or does not exist.');
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      // Lazy cleanup of expired session
      try {
        await this.prisma.session.delete({ where: { id: session.id } });
      } catch {
        // Suppress cleanup failure
      }
      throw new UnauthorizedException('Session token has expired. Please re-authenticate.');
    }

    const graph = await loadUserTenantGraph(this.prisma, session.userId);
    if (!graph) {
      throw new UnauthorizedException('Session user no longer exists.');
    }

    // Strip sensitive credential fields before attaching user & session to request context
    const {
      passwordHash: _passwordHash,
      totpSecretCipher: _totpSecretCipher,
      ...safeUser
    } = { ...graph.user, memberships: graph.memberships, assignedPrograms: graph.assignedPrograms } as any;
    const { user: _rawSessionUser, ...safeSession } = session as any;
    const activeMemberships = Array.isArray(safeUser.memberships)
      ? safeUser.memberships.filter((m: any) => !m.status || m.status === 'ACTIVE')
      : [];
    const activePrograms = Array.isArray(safeUser.assignedPrograms)
      ? safeUser.assignedPrograms.filter((p: any) => p.isActive !== false)
      : [];
    safeUser.memberships = activeMemberships;
    safeUser.assignedPrograms = activePrograms;

    request.user = safeUser;
    request.session = safeSession;

    // Optional: resolve active organization if requested via header
    const requestedOrgId = request.headers?.['x-organization-id'] as string | undefined;
    if (requestedOrgId && typeof requestedOrgId === 'string') {
      const activeMembership = activeMemberships.find(
        (m: any) => m.organizationId === requestedOrgId || m.organization?.slug === requestedOrgId,
      );
      if (activeMembership) {
        request.activeMembership = activeMembership;
        request.organization = activeMembership.organization;
      }
    }

    return true;
  }
}
