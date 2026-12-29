import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ProgramDefenderRole } from '@prisma/client';
import { PROGRAM_ROLES_KEY } from '../decorators/program-roles.decorator.js';
import { PrismaService } from '../../database/prisma.service.js';

@Injectable()
export class ProgramRolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<ProgramDefenderRole[]>(
      PROGRAM_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException('Authentication required before evaluating program roles.');
    }

    // Route params take precedence over headers; reject conflicting identifiers
    const paramProgram = request.params?.programId || request.params?.programSlug;
    const headerProgram = request.headers?.['x-program-id'];
    const queryProgram = request.query?.programId;

    if (paramProgram && headerProgram && paramProgram !== headerProgram) {
      throw new ForbiddenException('Conflicting program scope in route parameter and header.');
    }

    const targetProgramIdentifier = paramProgram || headerProgram || queryProgram;

    if (!targetProgramIdentifier || typeof targetProgramIdentifier !== 'string') {
      throw new ForbiddenException(
        'Missing target program context (x-program-id) for triage role evaluation.',
      );
    }

    const assignedPrograms = Array.isArray(user.assignedPrograms) ? user.assignedPrograms : [];
    const assignment = assignedPrograms.find(
      (p: any) =>
        p.isActive !== false &&
        (p.programId === targetProgramIdentifier ||
          p.program?.slug === targetProgramIdentifier),
    );

    if (!assignment) {
      // Org owners/admins inherit program triage access ONLY for programs proven to belong to their active org
      const orgId = request.organization?.id || request.headers?.['x-organization-id'];
      const memberships = Array.isArray(user.memberships) ? user.memberships : [];
      const adminMembership = orgId
        ? memberships.find(
            (m: any) =>
              (!m.status || m.status === 'ACTIVE') &&
              (m.organizationId === orgId || m.organization?.slug === orgId) &&
              (m.role === 'ORG_OWNER' || m.role === 'ORG_ADMIN'),
          )
        : undefined;

      if (adminMembership) {
        const resolvedOrgId = adminMembership.organizationId;
        let programOwnedByOrg = false;

        if (this.prisma) {
          const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            targetProgramIdentifier,
          );
          const prog = await this.prisma.withTenantContext(resolvedOrgId, (tx) =>
            tx.program.findFirst({
              where: isUuid
                ? { id: targetProgramIdentifier, organizationId: resolvedOrgId }
                : { slug: targetProgramIdentifier, organizationId: resolvedOrgId },
              select: { id: true },
            }),
          );
          programOwnedByOrg = Boolean(prog);
        } else if (request.organization?.id === resolvedOrgId && request.program?.organizationId === resolvedOrgId) {
          programOwnedByOrg = true;
        }

        if (programOwnedByOrg) {
          request.activeMembership = adminMembership;
          request.activeProgramAssignment = {
            programId: targetProgramIdentifier,
            role: ProgramDefenderRole.LEAD_TRIAGER,
            inheritedFromOrgRole: adminMembership.role,
          };
          return true;
        }
      }

      throw new ForbiddenException('You are not assigned as a defender to this security program.');
    }

    const hasRole = requiredRoles.includes(assignment.role);
    if (!hasRole) {
      throw new ForbiddenException(
        `Insufficient triage role: Required [${requiredRoles.join(', ')}], current role is [${assignment.role}].`,
      );
    }

    request.activeProgramAssignment = assignment;
    return true;
  }
}
