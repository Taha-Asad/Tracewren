import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { MembershipRole } from '@prisma/client';
import { ROLES_KEY } from '../decorators/roles.decorator.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<MembershipRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // If no roles specified on endpoint, pass
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException('Authentication required before evaluating role permissions.');
    }

    // Route params take precedence over headers; reject conflicting identifiers (header smuggling protection)
    const paramOrg = request.params?.orgId || request.params?.orgSlug;
    const headerOrg = request.headers?.['x-organization-id'];
    const queryOrg = request.query?.orgId;

    if (paramOrg && headerOrg && paramOrg !== headerOrg) {
      throw new ForbiddenException('Conflicting organization scope in route parameter and header.');
    }

    const targetOrgIdentifier = paramOrg || headerOrg || queryOrg;

    if (!targetOrgIdentifier || typeof targetOrgIdentifier !== 'string') {
      throw new ForbiddenException(
        'Missing organization scope context (x-organization-id) for role authorization.',
      );
    }

    const memberships = Array.isArray(user.memberships) ? user.memberships : [];

    // Match ACTIVE membership for target organization
    const membership = memberships.find(
      (m: any) =>
        (!m.status || m.status === 'ACTIVE') &&
        (m.organizationId === targetOrgIdentifier ||
          m.organization?.slug === targetOrgIdentifier),
    );

    if (!membership) {
      throw new ForbiddenException('You are not an active member of the requested organization.');
    }

    const hasPermission = requiredRoles.includes(membership.role);
    if (!hasPermission) {
      throw new ForbiddenException(
        `Insufficient role clearance: Required [${requiredRoles.join(', ')}], current role is [${membership.role}].`,
      );
    }

    // Attach active membership to request
    request.activeMembership = membership;
    request.organization = membership.organization;

    return true;
  }
}
