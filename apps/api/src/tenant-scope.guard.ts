import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from './database/prisma.service.js';
import { IS_PUBLIC_KEY } from './auth/decorators/public.decorator.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

@Injectable()
export class TenantScopeGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService, private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [context.getHandler(), context.getClass()])) return true;
    const req = context.switchToHttp().getRequest();
    const user = req.user;
    if (!user?.id) throw new ForbiddenException('Authenticated user context is required.');

    const basePath = String(req.baseUrl || '').replace(/\/$/, '');
    const routePath = String(req.route?.path || '');
    const path = routePath.startsWith(basePath) ? routePath : `${basePath}${routePath}`;
    const normalizedPath = path.replace(/^\/api(?=\/)/, '');
    const method = String(req.method || 'GET').toUpperCase();
    const reportRoute = normalizedPath.includes('/reports/:id');
    const defenderRoute = normalizedPath.includes('/defenders/:id');
    const githubRoute = normalizedPath.includes('/organizations/:id/github');
    const dto = req.body || {};

    const queryOrgId = stringOrUndefined(req.query?.orgId);
    const bodyOrgId = stringOrUndefined(dto.organizationId);
    const headerOrgId = stringOrUndefined(req.headers?.['x-organization-id']);
    // Any /organizations/:id/... route is scoped to that organization (GitHub config, FR-8.4 quota).
    const orgParamRoute = normalizedPath.includes('/organizations/:id/');
    const paramGithubOrgId = orgParamRoute ? stringOrUndefined(req.params?.id) : undefined;

    // Reject conflicting organization identifiers across request sources
    const suppliedOrgIds = [paramGithubOrgId, queryOrgId, bodyOrgId, headerOrgId].filter(
      (v): v is string => Boolean(v),
    );
    if (new Set(suppliedOrgIds).size > 1) {
      throw new ForbiddenException('Conflicting organization scope identifiers are forbidden.');
    }

    // Reject conflicting program identifiers across request sources (Audit #85 F5)
    const headerProgramId = stringOrUndefined(req.headers?.['x-program-id']);
    const queryProgramId = stringOrUndefined(req.query?.programId);
    const bodyProgramId = stringOrUndefined(dto.programId);
    const suppliedProgramIds = [headerProgramId, queryProgramId, bodyProgramId].filter(
      (v): v is string => Boolean(v),
    );
    if (new Set(suppliedProgramIds).size > 1) {
      throw new ForbiddenException('Conflicting program scope identifiers are forbidden.');
    }

    let organizationId = paramGithubOrgId || queryOrgId || bodyOrgId || headerOrgId;
    const organizationSlug = stringOrUndefined(req.query?.orgSlug) || stringOrUndefined(dto.orgSlug);
    const memberships = Array.isArray(user.memberships) ? user.memberships : [];
    const activeMemberships = memberships.filter((m: any) => m.status === 'ACTIVE');

    const runWithTenant = async <T>(orgId: string, fn: (tx: any) => Promise<T>): Promise<T> =>
      this.prisma.withTenantContext(orgId, fn);

    if (organizationId && !UUID_REGEX.test(organizationId) && !organizationSlug) {
      // Resolve slug strictly from caller's active hydrated memberships (RLS-safe, zero unscoped query)
      const byMembershipSlug = activeMemberships.find(
        (m: any) => m.organization?.slug?.toLowerCase() === organizationId!.toLowerCase(),
      );
      if (byMembershipSlug) {
        organizationId = byMembershipSlug.organizationId;
      }
    }

    if (!organizationId && organizationSlug) {
      const byMembershipSlug = activeMemberships.find(
        (m: any) => m.organization?.slug?.toLowerCase() === organizationSlug.toLowerCase(),
      );
      if (byMembershipSlug) {
        organizationId = byMembershipSlug.organizationId;
      }
    }

    if (reportRoute) {
      const id = stringOrUndefined(req.params?.id);
      if (!id) throw new ForbiddenException('Report is outside the active organization.');
      const isUuid = UUID_REGEX.test(id);
      const candidateOrgIds = organizationId
        ? [organizationId]
        : activeMemberships.map((m: any) => m.organizationId).filter((oid: unknown): oid is string => typeof oid === 'string' && UUID_REGEX.test(oid));
      let foundReport: { organizationId: string } | null = null;
      for (const candOrgId of candidateOrgIds) {
        const r = await runWithTenant<{ organizationId: string } | null>(candOrgId, (tx) =>
          tx.report.findFirst({
            where: isUuid
              ? { id, organizationId: candOrgId }
              : { displayId: { equals: id, mode: 'insensitive' }, organizationId: candOrgId },
            select: { organizationId: true },
          }),
        );
        if (r) {
          foundReport = r;
          break;
        }
      }
      if (!foundReport) throw new ForbiddenException('Report is outside the active organization.');
      if (organizationId && organizationId !== foundReport.organizationId) {
        throw new ForbiddenException('Cross-tenant report access is forbidden.');
      }
      organizationId = foundReport.organizationId;
    } else if (defenderRoute) {
      const defenderId = stringOrUndefined(req.params?.id);
      if (!defenderId || !UUID_REGEX.test(defenderId)) {
        throw new ForbiddenException('Defender is outside the active organization.');
      }
      const candidateOrgIds = organizationId
        ? [organizationId]
        : activeMemberships.map((m: any) => m.organizationId).filter((oid: unknown): oid is string => typeof oid === 'string' && UUID_REGEX.test(oid));
      let foundDefender: { organizationId: string } | null = null;
      for (const candOrgId of candidateOrgIds) {
        const d = await runWithTenant<{ organizationId: string } | null>(candOrgId, (tx) =>
          tx.programDefender.findUnique({ where: { id: defenderId }, select: { organizationId: true } }),
        );
        if (d) {
          foundDefender = d;
          break;
        }
      }
      if (!foundDefender) throw new ForbiddenException('Defender is outside the active organization.');
      if (organizationId && organizationId !== foundDefender.organizationId) {
        throw new ForbiddenException('Cross-tenant defender access is forbidden.');
      }
      organizationId = foundDefender.organizationId;
    }

    if (!organizationId) throw new ForbiddenException('An active organization context is required.');

    const membership = activeMemberships.find((m: any) => m.organizationId === organizationId);
    if (!membership) throw new ForbiddenException('Active membership in this organization is required.');

    // Block ORG_READONLY from any mutating HTTP verb
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && membership.role === 'ORG_READONLY') {
      throw new ForbiddenException('Read-only organization members cannot perform write operations.');
    }

    // Admin-only routes (including GET/POST org GitHub integration config, invitations, programs, defender revocation)
    const adminOnly =
      (method === 'POST' && normalizedPath === '/v1/programs') ||
      (method === 'DELETE' && defenderRoute) ||
      // Reading the connected repository, listing commits and checking one are defender work (G-08); FR-6.4 keeps
      // changing the connection with the owner.
      (githubRoute && method !== 'GET' && !normalizedPath.endsWith('/github/verify-commit')) ||
      (githubRoute && membership.role === 'ORG_READONLY') ||
      normalizedPath === '/v1/invitations/send' ||
      normalizedPath === '/v1/invitations/outbox';

    if (adminOnly && !['ORG_OWNER', 'ORG_ADMIN'].includes(membership.role)) {
      throw new ForbiddenException('Organization owner or administrator role is required.');
    }

    const organization = await runWithTenant(organizationId, (tx) =>
      tx.organization.findUnique({ where: { id: organizationId } }),
    );
    if (!organization) {
      throw new ForbiddenException('Active organization record not found.');
    }
    req.organization = organization;
    req.activeMembership = membership;
    return true;
  }
}
