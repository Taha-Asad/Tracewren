interface SenderUser {
  fullName?: string | null;
  email?: string | null;
  memberships?: Array<{ role: string }>;
  assignedPrograms?: Array<{ role: string }>;
}

const ORG_ROLE: Record<string, string> = { ORG_OWNER: 'Organization Owner', ORG_ADMIN: 'Organization Admin' };
const PROGRAM_ROLE: Record<string, string> = { LEAD_TRIAGER: 'Lead Triager', REVIEWER: 'Code Reviewer', REMEDIATOR: 'Remediation Engineer' };

/** Who wrote a message, in words. A guest has no account, so nothing but "Researcher" can be said about them. */
export function senderNameAndRole(actorType: string, user: SenderUser | null | undefined): { name: string; role: string } {
  const name = user?.fullName || user?.email?.split('@')[0];
  if (actorType === 'HUNTER' || actorType === 'GUEST') {
    return { name: name || 'Researcher', role: actorType === 'GUEST' ? 'Guest Researcher' : 'Security Researcher' };
  }
  return {
    name: name || 'Workspace Defender',
    role: ORG_ROLE[user?.memberships?.[0]?.role ?? ''] ?? PROGRAM_ROLE[user?.assignedPrograms?.[0]?.role ?? ''] ?? 'Program Triager',
  };
}
